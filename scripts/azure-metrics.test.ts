import { expect, test } from "bun:test";
import { addReadings, groups, hourlyEvents, readGroup, readingWindow, type Resource } from "./azure-metrics";

const group = (name: string) => groups.find((candidate) => candidate.name === name)!;
const metric = (value: string, data: object[], test?: string) => ({
  name: { value }, timeseries: [{ metadatavalues: test ? [{ name: { value: "availabilityResult/name" }, value: test }] : [], data }],
}) as never;

test("keeps counted zeros and leaves missing readings out", () => {
  const hours = new Map();
  addReadings(hours, group("web app").fields, [
    metric("Requests", [{ timeStamp: "2026-12-24T10:00:00Z", total: 120 }, { timeStamp: "2026-12-24T11:00:00Z", total: null }]),
    metric("Http5xx", [{ timeStamp: "2026-12-24T10:00:00Z", total: 0 }]),
  ]);
  const events = hourlyEvents(hours);
  expect(events).toHaveLength(1);
  expect(events[0].timestamp).toBe("2026-12-24T10:00:00.000Z");
  expect(events[0].properties).toMatchObject({ web_requests: 120, web_http_5xx: 0 });
  expect(events[0].properties).not.toHaveProperty("web_http_4xx");
});

test("a short database outage lowers the hour's liveness", () => {
  const hours = new Map();
  const data = Array.from({ length: 12 }, (_, i) => ({ timeStamp: new Date(Date.UTC(2026, 11, 24, 10, i * 5)).toISOString(), maximum: i < 3 ? 0 : 1 }));
  addReadings(hours, group("database liveness").fields, [metric("is_db_alive", data)]);
  expect(hourlyEvents(hours)[0].properties).toMatchObject({ db_alive_ratio: 0.75 });
});

test("splits availability by component and ignores unknown tests", () => {
  const hours = new Map();
  const data = [{ timeStamp: "2026-12-24T10:00:00Z", average: 99 }];
  for (const name of ["catraders-prod-web-availability", "catraders-prod-studio-availability", "other"]) {
    addReadings(hours, group("availability").fields, [metric("availabilityResults/availabilityPercentage", data, name)]);
  }
  expect(Object.keys(hours.get("2026-12-24T10:00:00.000Z"))).toEqual(["web_availability_percent", "studio_availability_percent"]);
});

test("repeated runs give an hour the same event ID", () => {
  const hours = new Map([["2026-12-24T10:00:00.000Z", { web_requests: 1 }]]);
  expect(hourlyEvents(hours)[0].uuid).toBe(hourlyEvents(new Map(hours))[0].uuid);
});

test("a partial run can't replace a complete reading", () => {
  const id = (readings: Record<string, number>, failed?: string[]) => hourlyEvents(new Map([["2026-12-24T10:00:00.000Z", readings]]), failed)[0].uuid;
  const complete = id({ web_requests: 1, db_cpu_percent_avg: 5 });
  expect(id({ web_requests: 1 }, ["database"])).not.toBe(complete);
  // Azure published the database metric late: the next run refreshes the same event.
  expect(id({ web_requests: 1 })).toBe(complete);
});

test("only resources that can be switched off may be absent", () => {
  const window = readingWindow(new Date());
  expect(readGroup(group("availability"), [], window)).toEqual([]);
  expect(readGroup(group("review queue"), [], window)).toEqual([]);
  expect(() => readGroup(group("database"), [], window)).toThrow();
});

test("reads completed hours only", () => {
  expect(readingWindow(new Date("2026-12-24T11:05:00Z"), 2)).toEqual({ start: "2026-12-24T08:00:00.000Z", end: "2026-12-24T10:00:00.000Z" });
  expect(readingWindow(new Date("2026-12-24T11:41:00Z"), 2).end).toBe("2026-12-24T11:00:00.000Z");
});

test("tells the website apart from the review worker, which shares its resource type", () => {
  const site = (kind: string): Resource => ({ id: "x", name: "x", type: "Microsoft.Web/sites", kind });
  expect([site("app,linux,container"), site("functionapp,linux")].map(group("web app").find)).toEqual([true, false]);
});
