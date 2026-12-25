import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { sendAnalytics } from "./analytics";
import { captureServerStart } from "./error-analytics";
import { leadEvents, statusChangeEvent } from "./form-analytics";

const saved = { token: process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN, site: process.env.SITE_URL };
beforeEach(() => {
  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = "phc_test";
  process.env.SITE_URL = "https://caelitelube.com";
});
afterEach(() => {
  for (const [key, value] of [["NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN", saved.token], ["SITE_URL", saved.site]] as const) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
});

const items = ["a", "b"].map((id) => ({
  sanityProductId: id, productTitle: `Product ${id}`, sku: null, quantity: 3,
  specificationsSnapshot: { categoryPath: ["Engine Oils", "PCMO"], attributes: [], inStock: true },
}));
const lead = { formType: "quote", reference: "RFQ-2026-12345", email: "buyer@shop.test", items } as const;

async function sentBatch(events: Parameters<typeof sendAnalytics>[0]) {
  let body = "";
  await sendAnalytics(events, async (_url, init) => { body = String(init.body); return { ok: true, status: 200 }; });
  return { body, batch: JSON.parse(body).batch as { event: string; distinct_id: string; uuid?: string; properties: Record<string, unknown> }[] };
}

test("a stored quote sends one lead and one event per line, without contact details", async () => {
  const { body, batch } = await sentBatch(leadEvents(new Headers({ "X-POSTHOG-DISTINCT-ID": "visitor", "X-POSTHOG-SESSION-ID": "s1" }), { ...lead, items: [...items] }));
  expect(batch.map(({ event }) => event)).toEqual(["form_submitted", "quote_item_requested", "quote_item_requested"]);
  expect(batch[0]).toMatchObject({ distinct_id: "visitor", properties: { form_type: "quote", item_count: 2, is_test: false, $session_id: "s1", $host: "caelitelube.com" } });
  expect(batch[1].properties).toMatchObject({ product_id: "a", category: "Engine Oils", quantity: 3 });
  expect(body).not.toContain("shop.test");
});

test("a lead without a PostHog ID is still counted, and repeats share an ID", () => {
  const [first] = leadEvents(new Headers(), { ...lead, items: [...items] });
  const [again] = leadEvents(new Headers(), { ...lead, items: [...items] });
  expect(first.distinctId).toBe("lead:RFQ-2026-12345");
  expect(first.properties.browser_linked).toBe(false);
  expect(first.key).toBe(again.key);
});

test("test inboxes are flagged", () => {
  const [event] = leadEvents(new Headers(), { formType: "inquiry", reference: "INQ-2026-12345", email: "Kush-Claude@AgentMail.to " });
  expect(event.properties.is_test).toBe(true);
});

test("status changes carry the lead's age", () => {
  const event = statusChangeEvent({
    formType: "quote", reference: lead.reference, previousStatus: "pending", status: "quoted", createdAt: new Date("2026-12-24T00:00:00Z"), isTest: false,
  }, new Date("2026-12-24T06:30:00Z"));
  expect(event.properties).toMatchObject({ previous_status: "pending", status: "quoted", hours_since_created: 6.5 });
});

test("nothing is sent locally or without a token, and failures don't throw", async () => {
  const events = leadEvents(new Headers(), { ...lead, items: [...items] });
  let calls = 0;
  const send = async () => { calls++; return { ok: true, status: 200 }; };
  process.env.SITE_URL = "http://localhost:3000";
  expect(await sendAnalytics(events, send)).toBe(false);
  process.env.SITE_URL = "https://caelitelube.com";
  delete process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
  expect(await sendAnalytics(events, send)).toBe(false);
  expect(calls).toBe(0);

  process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN = "phc_test";
  const error = spyOn(console, "error").mockImplementation(() => {});
  try {
    expect(await sendAnalytics(events, async () => { throw new Error("down"); })).toBe(false);
  } finally {
    error.mockRestore();
  }
});

test("a server start waits longer than other events, because startup blocks the process", async () => {
  const timeout = spyOn(AbortSignal, "timeout");
  const request = spyOn(globalThis, "fetch").mockResolvedValue(new Response("{}"));
  try {
    expect(await captureServerStart()).toBe(true);
    expect(timeout).toHaveBeenCalledWith(60_000);
    expect(JSON.parse(String(request.mock.calls[0][1]?.body)).batch[0].event).toBe("server_started");
  } finally {
    timeout.mockRestore();
    request.mockRestore();
  }
});
