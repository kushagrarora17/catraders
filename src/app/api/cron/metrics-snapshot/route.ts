import { NextResponse } from "next/server";
import { getWriteClient } from "@/sanity/write-client";
import { denyCron } from "@/server/cron-auth";
import { getDb } from "@/server/db";
import { runMetricsSnapshot } from "@/server/metrics-snapshot";

/** POST /api/cron/metrics-snapshot — lead backlog and worker state for PostHog. Header: `x-cron-secret`. */
export async function POST(req: Request) {
  const denied = denyCron(req, "metrics-snapshot");
  if (denied) return denied;
  const result = await runMetricsSnapshot({ getDb, getSanity: getWriteClient });
  return NextResponse.json(result, { status: result.ok ? 200 : 502 });
}
