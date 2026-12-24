import { afterEach, expect, test } from "bun:test";
import { POST } from "./route";

const saved = process.env.CRON_SECRET;
afterEach(() => {
  if (saved === undefined) delete process.env.CRON_SECRET;
  else process.env.CRON_SECRET = saved;
});

test("refuses callers without the cron secret", async () => {
  process.env.CRON_SECRET = "test-cron-secret";
  const request = (headers?: HeadersInit) => POST(new Request("http://localhost/api/cron/metrics-snapshot", { method: "POST", headers }));
  expect((await request()).status).toBe(401);
  expect((await request({ "x-cron-secret": "nope" })).status).toBe(401);
});
