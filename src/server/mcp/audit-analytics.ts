import "server-only";
import { createHash } from "node:crypto";
import { PostHog } from "posthog-node";

export type AuditAnalyticsEvent = {
  correlationId: string;
  operatorEmail: string;
  action: string;
  targets: string[];
  outcome: "started" | "completed" | "failed";
};

const MAX_TARGETS = 50;
let client: PostHog | null | undefined;

/** Pseudonymous distinct ID: the operator email is never sent to PostHog. */
export const operatorDistinctId = (email: string) =>
  `operator:${createHash("sha256").update(email.trim().toLowerCase()).digest("hex").slice(0, 32)}`;

function getClient() {
  if (client !== undefined) return client;
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  if (!token || process.env.NODE_ENV !== "production") return (client = null);
  client = new PostHog(token, {
    host: process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://m.caelitelube.com",
    flushAt: 1,
    flushInterval: 1000,
    requestTimeout: 3000,
    fetchRetryCount: 0,
    disableGeoip: true,
  });
  client.on("error", () => console.error("[analytics] MCP audit capture failed"));
  return client;
}

/**
 * Best-effort, fire-and-forget mirror of an audit row. Never throws, never awaited
 * by callers; PostgreSQL remains the system of record. Sends identifiers only:
 * no tool arguments, CSV content or customer details.
 */
export function captureAuditEvent(event: AuditAnalyticsEvent, getPostHog: () => Pick<PostHog, "capture"> | null = getClient) {
  try {
    getPostHog()?.capture({
      distinctId: operatorDistinctId(event.operatorEmail),
      event: "mcp_audit_event",
      properties: {
        correlation_id: event.correlationId,
        tool: event.action,
        outcome: event.outcome,
        targets: event.targets.slice(0, MAX_TARGETS),
        target_count: event.targets.length,
        $process_person_profile: false,
      },
    });
  } catch {
    console.error("[analytics] MCP audit capture failed");
  }
}
