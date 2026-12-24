import "server-only";
import { count, min, notInArray, sql } from "drizzle-orm";
import type { SanityClient } from "@sanity/client";
import { type AnalyticsEvent, sendAnalytics } from "./analytics";
import type { Database } from "./db";
import { inquiries, quoteRequests, quoteStatus } from "./db/schema";
import { type FormType, TEST_EMAIL_DOMAINS } from "./form-analytics";

const REVIEW_STATUSES = ["pending", "reviewing", "complete", "failed", "outdated"] as const;
const HOUR_MS = 3_600_000;

type StatusRow = { status: string; count: number; oldest: Date | null };

async function leadCounts(db: Database, formType: FormType): Promise<StatusRow[]> {
  const table = formType === "quote" ? quoteRequests : inquiries;
  const email = formType === "quote" ? quoteRequests.customerEmail : inquiries.email;
  return db
    .select({ status: table.status, count: count(), oldest: min(table.createdAt) })
    .from(table)
    .where(notInArray(sql`split_part(lower(${email}), '@', 2)`, TEST_EMAIL_DOMAINS))
    .groupBy(table.status);
}

function leadBacklog(formType: FormType, rows: StatusRow[], now: Date): AnalyticsEvent[] {
  // Every status is reported, so a zero here is a counted zero rather than a missing reading.
  return quoteStatus.enumValues.map((status) => {
    const row = rows.find((candidate) => candidate.status === status);
    return {
      event: "lead_backlog_snapshot",
      distinctId: "system:web",
      timestamp: now,
      properties: {
        form_type: formType,
        status,
        lead_count: row?.count ?? 0,
        oldest_age_hours: row?.oldest ? Math.round((now.getTime() - row.oldest.getTime()) / HOUR_MS) : undefined,
      },
    };
  });
}

async function databaseEvents(getDatabase: () => Database, now: Date) {
  const db = getDatabase();
  const quotes = await leadCounts(db, "quote");
  const inquiryRows = await leadCounts(db, "inquiry");
  return [...leadBacklog("quote", quotes, now), ...leadBacklog("inquiry", inquiryRows, now)];
}

async function reviewEvents(getSanity: () => Pick<SanityClient, "fetch">, now: Date): Promise<AnalyticsEvent[]> {
  const statuses = await getSanity().fetch<string[]>(
    `*[_type == "contentReview" && vertical == "automotive"].status`, {}, { perspective: "raw" });
  return REVIEW_STATUSES.map((status) => ({
    event: "content_review_snapshot",
    distinctId: "system:web",
    timestamp: now,
    properties: { status, review_count: statuses.filter((candidate) => candidate === status).length },
  }));
}

/** Runs one source; its failure is itself a reading and doesn't hide the other source. */
async function checked(dependency: string, now: Date, read: () => Promise<AnalyticsEvent[]>) {
  const started = performance.now();
  let events: AnalyticsEvent[] = [];
  let ok = true;
  try {
    events = await read();
  } catch {
    ok = false;
    console.error(`[metrics-snapshot] ${dependency} read failed`);
  }
  events.push({
    event: "dependency_check",
    distinctId: "system:web",
    timestamp: now,
    properties: { dependency, ok, success: ok ? 1 : 0, duration_ms: Math.round(performance.now() - started) },
  });
  return { ok, events };
}

interface Dependencies {
  getDb: () => Database;
  getSanity: () => Pick<SanityClient, "fetch">;
  send?: typeof sendAnalytics;
  now?: Date;
}

/** Sends current lead, review-worker and dependency state to PostHog as counts only. */
export async function runMetricsSnapshot({ getDb, getSanity, send = sendAnalytics, now = new Date() }: Dependencies) {
  const [database, sanity] = await Promise.all([
    checked("database", now, () => databaseEvents(getDb, now)),
    checked("sanity", now, () => reviewEvents(getSanity, now)),
  ]);
  const sent = await send([...database.events, ...sanity.events]);
  return { ok: sent && database.ok && sanity.ok, sent, database: database.ok, sanity: sanity.ok };
}
