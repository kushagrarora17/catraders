import { connection, NextResponse } from "next/server";

/** Liveness probe for Azure App Service / Container Apps. */
export async function GET() {
  await connection();
  return NextResponse.json({ status: "ok" });
}
