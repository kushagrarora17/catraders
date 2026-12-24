import "server-only";
import { getSiteUrl } from "@/features/site/url";
import { eventUuid } from "./analytics-uuid";

export interface AnalyticsEvent {
  event: string;
  distinctId: string;
  /** Never put contact details, message bodies or error messages in here. */
  properties: Record<string, unknown>;
  /** Stable identity of the occurrence. PostHog collapses events that repeat it. */
  key?: string;
  timestamp?: Date;
}

type Fetch = (url: URL, init: RequestInit) => Promise<Pick<Response, "ok" | "status">>;

function siteHostname() {
  try {
    return new URL(getSiteUrl()).hostname;
  } catch {
    return "localhost";
  }
}

const isLocal = (hostname: string) => /^(localhost|127\.0\.0\.1|\[::1\])$/.test(hostname);

/** Sends server-side events to PostHog. Resolves to false instead of throwing. */
export async function sendAnalytics(events: AnalyticsEvent[], send: Fetch = fetch) {
  const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  // The container listens on 0.0.0.0, so the request's own hostname doesn't identify the site.
  const hostname = siteHostname();
  if (!token || isLocal(hostname)) return false;
  const now = new Date();
  try {
    const response = await send(new URL("/batch/", process.env.NEXT_PUBLIC_POSTHOG_HOST || "https://m.caelitelube.com"), {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        api_key: token,
        batch: events.map(({ event, distinctId, properties, key, timestamp }) => ({
          event,
          distinct_id: distinctId,
          timestamp: (timestamp ?? now).toISOString(),
          ...(key && { uuid: eventUuid(key) }),
          properties: { $host: hostname, $process_person_profile: false, $geoip_disable: true, ...properties },
        })),
      }),
      signal: AbortSignal.timeout(3000),
    });
    if (!response.ok) console.error("[analytics] Capture failed", response.status);
    return response.ok;
  } catch {
    console.error("[analytics] Capture failed");
    return false;
  }
}
