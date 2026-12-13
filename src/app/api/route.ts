import { NextResponse } from "next/server";

/**
 * GET /api — frontend liveness probe.
 * Used by uptime monitors and the Vercel deployment checklist to confirm the
 * Next.js app itself is up (the backend has its own /ready endpoint, reached
 * through /api/proxy/ready or the hourly /api/cron/health job).
 */
export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "masarx-front",
    time: new Date().toISOString(),
  });
}
