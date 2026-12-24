import { execFileSync } from "node:child_process";
import { eventUuid } from "../src/server/analytics-uuid";

export type Resource = { id: string; type: string; kind?: string | null; name: string };
type Aggregation = "average" | "total" | "maximum";
type Point = { timeStamp: string } & Partial<Record<Aggregation, number | null>>;
type Metric = { name: { value: string }; timeseries: { metadatavalues?: { name: { value: string }; value: string }[]; data: Point[] }[] };
type Field = { metric: string; aggregation: Aggregation; property: string };
type Group = { name: string; find: (resource: Resource) => boolean; suffix?: string; interval: "PT5M" | "PT1H"; filter?: string; enabledBy?: string; fields: Field[] };
type Hours = Map<string, Record<string, number>>;

const HOUR_MS = 3_600_000;
const typed = (type: string) => (resource: Resource) => resource.type.toLowerCase() === type.toLowerCase();
const isFunction = (resource: Resource) => (resource.kind ?? "").toLowerCase().includes("functionapp");

/** Azure platform metrics that make up one hourly reading. Names are Azure's; properties are ours. */
export const groups: Group[] = [
  {
    name: "web app", interval: "PT1H",
    find: (resource) => typed("Microsoft.Web/sites")(resource) && !isFunction(resource),
    fields: [
      { metric: "Requests", aggregation: "total", property: "web_requests" },
      { metric: "Http4xx", aggregation: "total", property: "web_http_4xx" },
      { metric: "Http5xx", aggregation: "total", property: "web_http_5xx" },
      { metric: "HttpResponseTime", aggregation: "average", property: "web_response_seconds_avg" },
    ],
  },
  {
    name: "service plan", interval: "PT1H", find: typed("Microsoft.Web/serverFarms"),
    fields: [
      { metric: "CpuPercentage", aggregation: "average", property: "plan_cpu_percent_avg" },
      { metric: "CpuPercentage", aggregation: "maximum", property: "plan_cpu_percent_max" },
      { metric: "MemoryPercentage", aggregation: "average", property: "plan_memory_percent_avg" },
    ],
  },
  {
    name: "database", interval: "PT1H", find: typed("Microsoft.DBforPostgreSQL/flexibleServers"),
    fields: [
      { metric: "cpu_percent", aggregation: "average", property: "db_cpu_percent_avg" },
      { metric: "memory_percent", aggregation: "average", property: "db_memory_percent_avg" },
      { metric: "storage_percent", aggregation: "average", property: "db_storage_percent_avg" },
      { metric: "active_connections", aggregation: "average", property: "db_connections_avg" },
      { metric: "connections_failed", aggregation: "total", property: "db_connections_failed" },
    ],
  },
  {
    // Azure only offers the maximum, so an hourly reading would hide a short outage: average five-minute ones.
    name: "database liveness", interval: "PT5M", find: typed("Microsoft.DBforPostgreSQL/flexibleServers"),
    fields: [{ metric: "is_db_alive", aggregation: "maximum", property: "db_alive_ratio" }],
  },
  {
    // Covers the content-review queue and its poison queue; Azure doesn't split this metric by queue.
    name: "review queue", enabledBy: "content_review_enabled", interval: "PT1H", suffix: "/queueServices/default",
    find: (resource) => typed("Microsoft.Storage/storageAccounts")(resource) && /^st.*rv/.test(resource.name),
    fields: [{ metric: "QueueMessageCount", aggregation: "average", property: "review_queue_messages" }],
  },
  {
    name: "availability", enabledBy: "runtime_alerts_enabled", interval: "PT1H", find: typed("Microsoft.Insights/components"),
    filter: "availabilityResult/name eq '*'",
    fields: [{ metric: "availabilityResults/availabilityPercentage", aggregation: "average", property: "availability_percent" }],
  },
];

/** The two availability tests share a metric; anything else in the component is ignored. */
function propertyName(field: Field, series: Metric["timeseries"][number]) {
  if (field.property !== "availability_percent") return field.property;
  const test = series.metadatavalues?.find((entry) => entry.name.value.toLowerCase() === "availabilityresult/name")?.value ?? "";
  const component = /-(web|studio)-availability$/.exec(test)?.[1];
  return component && `${component}_availability_percent`;
}

const hourOf = (timeStamp: string) => new Date(Math.floor(Date.parse(timeStamp) / HOUR_MS) * HOUR_MS).toISOString();

function hourlyMeans(points: Point[], aggregation: Aggregation) {
  const readings = new Map<string, number[]>();
  for (const point of points) {
    const value = point[aggregation];
    // Azure returns gaps as null or omits them. A gap stays a gap; it never becomes zero.
    if (typeof value !== "number") continue;
    const hour = hourOf(point.timeStamp);
    readings.set(hour, [...(readings.get(hour) ?? []), value]);
  }
  return [...readings].map(([hour, values]) => [hour, values.reduce((sum, value) => sum + value, 0) / values.length] as const);
}

function addSeries(hours: Hours, field: Field, series: Metric["timeseries"][number]) {
  const property = propertyName(field, series);
  if (!property) return;
  for (const [hour, value] of hourlyMeans(series.data, field.aggregation)) {
    hours.set(hour, { ...hours.get(hour), [property]: Math.round(value * 1000) / 1000 });
  }
}

export function addReadings(hours: Hours, fields: Field[], metrics: Metric[]) {
  for (const field of fields) {
    const metric = metrics.find((candidate) => candidate.name.value === field.metric);
    for (const series of metric?.timeseries ?? []) addSeries(hours, field, series);
  }
}

/**
 * One event per hour, identified by the hour and the sources that failed. Overlapping runs refresh it, while
 * a run that couldn't read every source gets its own ID and never replaces a complete reading.
 */
export function hourlyEvents(hours: Hours, failed: string[] = []) {
  return [...hours].sort(([a], [b]) => a.localeCompare(b)).map(([hour, readings]) => ({
    event: "system_metrics_hourly",
    distinct_id: "system:azure",
    timestamp: hour,
    uuid: eventUuid(`system_metrics_hourly:${hour}:${failed.join()}`),
    properties: { ...readings, $process_person_profile: false, $geoip_disable: true },
  }));
}

/** Completed hours only, with ten minutes for Azure to finish publishing the last one. */
export function readingWindow(now: Date, lookbackHours = 24) {
  const end = Math.floor((now.getTime() - 10 * 60_000) / HOUR_MS) * HOUR_MS;
  return { start: new Date(end - lookbackHours * HOUR_MS).toISOString(), end: new Date(end).toISOString() };
}

function command(binary: string, args: string[]) {
  // Provider errors can contain resource details, so callers print a fixed message instead.
  return JSON.parse(execFileSync(binary, [...args, "-o", "json"], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"], maxBuffer: 16 * 1024 * 1024 }));
}

export function readGroup(group: Group, resources: Resource[], window: { start: string; end: string }): Metric[] {
  const matches = resources.filter(group.find);
  if (!matches.length && group.enabledBy) {
    console.log(`::warning::No ${group.name} metrics: the resource doesn't exist. Expected only while Terraform variable ${group.enabledBy} is off`);
    return [];
  }
  if (matches.length !== 1) throw new Error("Expected exactly one resource");
  return command("az", [
    "monitor", "metrics", "list", "--resource", `${matches[0].id}${group.suffix ?? ""}`,
    "--metrics", ...new Set(group.fields.map((field) => field.metric)),
    "--aggregation", ...new Set(group.fields.map((field) => field.aggregation[0].toUpperCase() + field.aggregation.slice(1))),
    "--interval", group.interval, "--start-time", window.start, "--end-time", window.end,
    ...(group.filter ? ["--filter", group.filter] : []),
  ]).value;
}

async function main() {
  const resourceGroup = process.env.AZURE_RESOURCE_GROUP;
  const token = process.env.POSTHOG_PROJECT_TOKEN;
  if (!resourceGroup || !token) throw new Error("Missing configuration");
  const resources: Resource[] = command("az", ["resource", "list", "-g", resourceGroup]);
  const window = readingWindow(new Date());
  const hours: Hours = new Map();
  const failed: string[] = [];
  for (const group of groups) {
    try {
      addReadings(hours, group.fields, readGroup(group, resources, window));
    } catch {
      // The others are still worth sending; the run fails at the end so the gap gets noticed.
      console.error(`::error::Could not read ${group.name} metrics`);
      failed.push(group.name);
      process.exitCode = 1;
    }
  }
  const batch = hourlyEvents(hours, failed);
  if (!batch.length) throw new Error("No readings");
  const response = await fetch(new URL("/batch/", process.env.POSTHOG_HOST || "https://m.caelitelube.com"), {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ api_key: token, batch }),
    signal: AbortSignal.timeout(30_000),
  });
  if (!response.ok) throw new Error("Capture failed");
  const properties = new Set(batch.flatMap(({ properties }) => Object.keys(properties).filter((key) => !key.startsWith("$"))));
  console.log(`Sent ${batch.length} hourly reading(s) with ${properties.size} metric(s): ${[...properties].sort().join(", ")}`);
}

if (import.meta.main) {
  main().catch(() => {
    console.error("::error::Azure metrics were not sent. Check Azure access and the PostHog settings; no provider response was logged.");
    process.exitCode = 1;
  });
}
