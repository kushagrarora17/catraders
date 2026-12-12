import "server-only";
import { and, eq } from "drizzle-orm";
import { getDb } from "@/server/db";
import { mcpOperators } from "@/server/db/schema";

export function normalizeOperatorEmail(email: string) {
  return email.trim().normalize("NFKC").toLowerCase();
}

type Operator = typeof mcpOperators.$inferSelect;

/** Database errors propagate, so callers fail closed when the allowlist cannot be read. */
async function findOperatorByEmail(email: string): Promise<Operator | null> {
  const [operator] = await getDb().select().from(mcpOperators)
    .where(and(eq(mcpOperators.email, normalizeOperatorEmail(email)), eq(mcpOperators.enabled, true)))
    .limit(1);
  return operator ?? null;
}

export async function authorizeGoogleOperator(email: string, verified: boolean, issuer: string, subject: string, hostedDomain?: string) {
  if (!verified) return null;
  const normalized = normalizeOperatorEmail(email);
  const domain = normalized.split("@")[1];
  const gmail = domain === "gmail.com";
  const verifiedWorkspace = !!hostedDomain && hostedDomain.toLowerCase() === domain;
  const operator = await findOperatorByEmail(normalized);
  if (!operator) return null;
  if (gmail || verifiedWorkspace) return operator;
  return operator.googleIssuer === issuer && operator.googleSubject === subject ? operator : null;
}

export async function authorizeMicrosoftOperator(issuer: string, subject: string) {
  const [operator] = await getDb().select().from(mcpOperators)
    .where(and(
      eq(mcpOperators.microsoftIssuer, issuer),
      eq(mcpOperators.microsoftSubject, subject),
      eq(mcpOperators.enabled, true),
    ))
    .limit(1);
  return operator ?? null;
}

export async function isActiveOperator(email: string, revision: string) {
  return (await findOperatorByEmail(email))?.revision === revision;
}
