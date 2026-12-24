import { afterAll, describe, expect, test } from "bun:test";
import { eq, inArray } from "drizzle-orm";
import { closeDb, getDb } from "@/server/db";
import { mcpOperators } from "@/server/db/schema";
import { authorizeGoogleOperator, authorizeMicrosoftOperator, isActiveOperator, normalizeOperatorEmail } from "./operators";

describe("operator identity normalization", () => {
  test("trims, applies Unicode NFKC normalization, and lowercases addresses", () => {
    expect(normalizeOperatorEmail("  Kush＠Example.COM ")).toBe("kush@example.com");
  });
});

// Integration test: runs only when a database is configured (bun run db:up && bun run db:migrate).
describe.skipIf(!process.env.DATABASE_URL)("operator allowlist (Postgres)", () => {
  const suffix = crypto.randomUUID().slice(0, 8);
  const gmail = `operator-${suffix}@gmail.com`;
  const other = `operator-${suffix}@example.org`;
  const google = "https://accounts.google.com";
  const microsoft = "https://login.microsoftonline.com/9188040d-6c67-4c5b-b112-36a304b66dad/v2.0";

  afterAll(async () => {
    await getDb().delete(mcpOperators).where(inArray(mcpOperators.email, [gmail, other]));
    await closeDb();
  });

  const revisionOf = async (email: string) =>
    (await getDb().select({ revision: mcpOperators.revision }).from(mcpOperators).where(eq(mcpOperators.email, email)))[0].revision;

  test("every edit, a restore included, issues a new revision", async () => {
    await getDb().insert(mcpOperators).values({ email: gmail });
    const enrolled = await revisionOf(gmail);
    expect(await isActiveOperator(gmail.toUpperCase(), enrolled)).toBe(true);

    await getDb().update(mcpOperators).set({ enabled: false }).where(eq(mcpOperators.email, gmail));
    expect(await isActiveOperator(gmail, await revisionOf(gmail))).toBe(false);
    await getDb().update(mcpOperators).set({ enabled: true }).where(eq(mcpOperators.email, gmail));
    const restored = await revisionOf(gmail);
    expect(restored).not.toBe(enrolled);
    expect(await isActiveOperator(gmail, enrolled)).toBe(false);
    expect(await isActiveOperator(gmail, restored)).toBe(true);
  });

  test("applies the Google and Microsoft identity rules", async () => {
    await getDb().insert(mcpOperators).values({ email: other });
    expect(await authorizeGoogleOperator(gmail, false, google, "s")).toBeNull();
    expect((await authorizeGoogleOperator(gmail, true, google, "any"))?.email).toBe(gmail);
    expect(await authorizeGoogleOperator(other, true, google, "s1")).toBeNull();
    expect((await authorizeGoogleOperator(other, true, google, "s1", "example.org"))?.email).toBe(other);

    await getDb().update(mcpOperators).set({ googleIssuer: google, googleSubject: "s1", microsoftIssuer: microsoft, microsoftSubject: "m1" })
      .where(eq(mcpOperators.email, other));
    expect((await authorizeGoogleOperator(other, true, google, "s1"))?.email).toBe(other);
    expect(await authorizeGoogleOperator(other, true, google, "s2")).toBeNull();
    expect((await authorizeMicrosoftOperator(microsoft, "m1"))?.email).toBe(other);
    expect(await authorizeMicrosoftOperator(microsoft, "m2")).toBeNull();

    await getDb().update(mcpOperators).set({ enabled: false }).where(eq(mcpOperators.email, other));
    expect(await authorizeMicrosoftOperator(microsoft, "m1")).toBeNull();
  });

  test("rejects unnormalized addresses and half bindings", async () => {
    const fails = async (query: PromiseLike<unknown>) => expect(Promise.resolve(query)).rejects.toThrow();
    await fails(getDb().insert(mcpOperators).values({ email: `Mixed-${suffix}@Example.org` }));
    await fails(getDb().update(mcpOperators).set({ googleSubject: null }).where(eq(mcpOperators.email, other)));
  });
});
