import { afterAll, describe, expect, spyOn, test } from "bun:test";
import { eq } from "drizzle-orm";
import type { AnalyticsEvent } from "./analytics";
import { closeDb, getDb } from "./db";
import { inquiries } from "./db/schema";
import { insertInquiry } from "./inquiries/repository";
import { runMetricsSnapshot } from "./metrics-snapshot";

const sanity = (statuses: string[]) => () => ({ fetch: async () => statuses }) as never;

async function snapshot(getDatabase: typeof getDb, statuses: string[] = []) {
  let events: AnalyticsEvent[] = [];
  const result = await runMetricsSnapshot({
    getDb: getDatabase, getSanity: sanity(statuses), send: async (sent) => { events = sent; return true; },
  });
  return { result, events };
}
const named = (events: AnalyticsEvent[], name: string) => events.filter(({ event }) => event === name).map(({ properties }) => properties);

test("a database failure is reported and doesn't hide worker state or invent zero leads", async () => {
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    const { result, events } = await snapshot(() => { throw new Error("no database"); }, ["failed", "failed", "complete"]);
    expect(result).toEqual({ ok: false, sent: true, database: false, sanity: true });
    expect(named(events, "lead_backlog_snapshot")).toEqual([]);
    expect(named(events, "content_review_snapshot")).toContainEqual({ status: "failed", review_count: 2 });
    expect(named(events, "dependency_check")).toContainEqual(expect.objectContaining({ dependency: "database", success: 0 }));
  } finally {
    error.mockRestore();
  }
});

describe.skipIf(!process.env.DATABASE_URL)("lead backlog (Postgres)", () => {
  const references: string[] = [];
  afterAll(async () => {
    for (const reference of references) await getDb().delete(inquiries).where(eq(inquiries.referenceNumber, reference));
    await closeDb();
  });

  const pendingInquiries = async () => {
    const { events } = await snapshot(getDb);
    const rows = named(events, "lead_backlog_snapshot");
    expect(rows).toHaveLength(10);
    return rows.find((row) => row.form_type === "inquiry" && row.status === "pending")!.lead_count as number;
  };

  test("counts leads by status and leaves test inboxes out", async () => {
    const before = await pendingInquiries();
    for (const email of ["owner@garage.test", "Check@AgentMail.to"]) {
      const { referenceNumber } = await insertInquiry(getDb(), {
        name: "Snapshot", business: "Garage", city: "Windsor", email, phone: "519-555-0101", category: undefined, message: undefined,
      });
      references.push(referenceNumber);
    }
    expect(await pendingInquiries()).toBe(before + 1);
  });
});
