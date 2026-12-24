/**
 * Manages the MCP operator allowlist (table mcp_operators). Run it as catraders_admin: the app role can only read.
 *
 *   bun run mcp:operator -- enroll <email>
 *   bun run mcp:operator -- bind-google <email> <issuer> <subject>
 *   bun run mcp:operator -- bind-microsoft <email> <issuer> <subject>
 *   bun run mcp:operator -- revoke <email>
 *   bun run mcp:operator -- restore <email>
 *   bun run mcp:operator -- list
 *
 * Every change gets a new revision from a database trigger, which invalidates the operator's existing grants.
 */
import { asc, eq } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { mcpOperators } from "../src/server/db/schema";

const usage = "Use enroll <email>, bind-google <email> <issuer> <subject>, bind-microsoft <email> <issuer> <subject>, revoke <email>, restore <email>, or list.";
const [action, rawEmail, issuer, subject] = process.argv.slice(2);
const connectionString = process.env.DATABASE_URL;
if (!connectionString) throw new Error("Set DATABASE_URL to the admin (catraders_admin) connection string for this command only.");

// The URL parser's own error would print the password.
if (!URL.canParse(connectionString)) throw new Error("DATABASE_URL is not a valid URL; percent-encode special characters in the password.");
const target = new URL(connectionString);
// An unencoded "/" in the password can parse as the path, which is printed below.
if (target.pathname.includes("@")) throw new Error("DATABASE_URL is not a valid URL; percent-encode special characters in the password.");
const pool = new Pool({ connectionString, max: 1, connectionTimeoutMillis: 10_000 });
const db = drizzle(pool);
console.error(`Database: ${target.hostname}${target.pathname}`);

function operatorEmail() {
  const email = rawEmail?.trim().normalize("NFKC").toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new Error("Enter a valid operator email address.");
  return email;
}

async function update(email: string, values: Partial<typeof mcpOperators.$inferInsert>) {
  const rows = await db.update(mcpOperators).set(values).where(eq(mcpOperators.email, email)).returning({ revision: mcpOperators.revision });
  if (!rows.length) throw new Error(`${email} is not enrolled; run enroll first.`);
}

function binding() {
  if (!issuer || !subject) throw new Error("A provider binding needs the verified OIDC issuer and subject.");
  return { issuer, subject };
}

async function list() {
  const rows = await db.select().from(mcpOperators).orderBy(asc(mcpOperators.email));
  console.table(rows.map((row) => ({
    email: row.email,
    enabled: row.enabled,
    google: row.googleSubject ? `${row.googleIssuer} ${row.googleSubject}` : "",
    microsoft: row.microsoftSubject ? `${row.microsoftIssuer} ${row.microsoftSubject}` : "",
    revision: row.revision.slice(0, 8),
    updated: row.updatedAt.toISOString(),
  })));
}

async function enroll(email: string) {
  const rows = await db.insert(mcpOperators).values({ email }).onConflictDoNothing().returning({ id: mcpOperators.id });
  if (!rows.length) throw new Error(`${email} is already enrolled; use restore to re-enable it.`);
}

const changes = new Map<string, (email: string) => Promise<void>>(Object.entries({
  enroll,
  revoke: (email: string) => update(email, { enabled: false }),
  restore: (email: string) => update(email, { enabled: true }),
  "bind-google": (email: string) => update(email, { googleIssuer: binding().issuer, googleSubject: binding().subject }),
  "bind-microsoft": (email: string) => update(email, { microsoftIssuer: binding().issuer, microsoftSubject: binding().subject }),
}));

async function run() {
  if (action === "list") return list();
  const change = changes.get(action ?? "");
  if (!change) throw new Error(usage);
  const email = operatorEmail();
  await change(email);
  console.log(`${action}: ${email} updated. Its existing MCP grants are no longer valid.`);
}

try {
  await run();
} catch (error) {
  // Drizzle wraps the database error in one that repeats the query and its parameters.
  const reason = error instanceof Error && error.cause instanceof Error ? error.cause : error;
  console.error(reason instanceof Error ? reason.message || String(reason) : String(reason));
  process.exitCode = 1;
} finally {
  await pool.end();
}
