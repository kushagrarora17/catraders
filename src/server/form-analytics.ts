import "server-only";
import type { NewQuote } from "@/server/quotes/repository";
import { type AnalyticsEvent, sendAnalytics } from "./analytics";

export type FormType = "inquiry" | "quote";

export const TEST_EMAIL_DOMAINS = ["agentmail.to", "example.com"];

const isTestEmail = (email: string) => TEST_EMAIL_DOMAINS.includes(email.trim().toLowerCase().split("@").at(-1) ?? "");

interface AcceptedLead {
  formType: FormType;
  reference: string;
  email: string;
  category?: string;
  items?: NewQuote["items"];
}

const header = (headers: Headers, name: string) => {
  const value = headers.get(name);
  return value && value.length <= 200 ? value : undefined;
};

export function leadEvents(headers: Headers, { formType, reference, email, category, items = [] }: AcceptedLead): AnalyticsEvent[] {
  const browserId = header(headers, "X-POSTHOG-DISTINCT-ID");
  const distinctId = browserId ?? `lead:${reference}`;
  const shared = {
    form_type: formType,
    lead_reference: reference,
    is_test: isTestEmail(email),
    $session_id: browserId && header(headers, "X-POSTHOG-SESSION-ID"),
  };
  return [
    {
      event: "form_submitted",
      distinctId,
      key: `form_submitted:${reference}`,
      properties: { ...shared, category, item_count: formType === "quote" ? items.length : undefined, browser_linked: !!browserId },
    },
    ...items.map((item) => ({
      event: "quote_item_requested",
      distinctId,
      key: `quote_item_requested:${reference}:${item.sanityProductId}`,
      properties: {
        ...shared,
        product_id: item.sanityProductId,
        product_title: item.productTitle,
        category: item.specificationsSnapshot.categoryPath[0],
        quantity: item.quantity,
        in_stock: item.specificationsSnapshot.inStock,
      },
    })),
  ];
}

export const captureLead = (headers: Headers, lead: AcceptedLead) => sendAnalytics(leadEvents(headers, lead));

interface StatusChange {
  formType: FormType;
  reference: string;
  previousStatus: string;
  status: string;
  createdAt: Date;
  isTest: boolean;
}

export function statusChangeEvent(change: StatusChange, now = new Date()): AnalyticsEvent {
  return {
    event: "lead_status_changed",
    distinctId: `lead:${change.reference}`,
    timestamp: now,
    properties: {
      form_type: change.formType,
      lead_reference: change.reference,
      previous_status: change.previousStatus,
      status: change.status,
      hours_since_created: Math.round((now.getTime() - change.createdAt.getTime()) / 36_000) / 100,
      is_test: change.isTest,
    },
  };
}

export async function captureStatusChange(
  formType: FormType, reference: string, before: { status: string; createdAt: Date; email: string }, status: string,
) {
  if (before.status === status) return;
  await sendAnalytics([statusChangeEvent({
    formType, reference, previousStatus: before.status, status, createdAt: before.createdAt, isTest: isTestEmail(before.email),
  })]);
}
