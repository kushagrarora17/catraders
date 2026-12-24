import { NextResponse } from "next/server";
import { denyCron } from "@/server/cron-auth";
import { getDb } from "@/server/db";
import { captureServerError } from "@/server/error-analytics";
import { runLeadDigest } from "@/server/leads/digest";

/** POST /api/cron/lead-digest — daily RFQ and inquiry summary. Header: `x-cron-secret`. */
export async function POST(req: Request) {
  const denied = denyCron(req, "lead-digest");
  if (denied) return denied;
  try {
    const result = await runLeadDigest(getDb);
    if (!result.ok) return NextResponse.json({ message: result.message }, { status: result.status });
    if (!result.sent) return NextResponse.json({ sent: false, reason: result.reason });
    return NextResponse.json({ sent: true, leadCount: result.leadCount, since: result.since, until: result.until });
  } catch (error) {
    void captureServerError(error, "/api/cron/lead-digest", "route");
    console.error("[lead-digest] Failed");
    return NextResponse.json({ message: "Digest failed" }, { status: 500 });
  }
}
