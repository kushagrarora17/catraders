import "server-only";
import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";

const digest = (value: string) => createHash("sha256").update(value).digest();

/** Checks the `x-cron-secret` header. Returns the refusal, or null when the caller is allowed. */
export function denyCron(req: Request, name: string) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    console.error(`[${name}] CRON_SECRET is not set`);
    return NextResponse.json({ message: "Cron secret not configured" }, { status: 500 });
  }
  if (!timingSafeEqual(digest(secret), digest(req.headers.get("x-cron-secret") ?? ""))) {
    return NextResponse.json({ message: "Unauthorized" }, { status: 401 });
  }
  return null;
}
