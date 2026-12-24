import { connection, NextResponse } from "next/server";

/** Liveness probe for Azure App Service / Container Apps. */
export async function GET() {
  // Without this the response would be prerendered at build time.
  await connection();
  return NextResponse.json({ status: "ok" });
}
