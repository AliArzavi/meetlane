import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** The deployed build, so open tabs can tell when a newer version is live. */
export function GET() {
  return NextResponse.json({ version: process.env.VERCEL_GIT_COMMIT_SHA || process.env.VERCEL_DEPLOYMENT_ID || "dev" }, { headers: { "Cache-Control": "no-store" } });
}
