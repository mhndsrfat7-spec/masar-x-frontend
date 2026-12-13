import { NextRequest, NextResponse } from "next/server";

/**
 * GET /api/cron/health — scheduled backend health probe (Vercel Cron).
 *
 * vercel.json schedules this endpoint hourly (Hobby plan: once per day). It
 * calls the real backend's /ready endpoint and returns a summary, so any
 * outage is visible in the Vercel dashboard → Observability → logs, and in
 * the cron job's own run history (Vercel dashboard → Crons).
 *
 * Security: when CRON_SECRET is set (Vercel Settings → Environment
 * Variables), Vercel sends it as `Authorization: Bearer <CRON_SECRET>` on
 * every cron invocation — we verify it to keep the endpoint closed to the
 * public. Without the variable, the endpoint stays open (useful for manual
 * checks, and it exposes nothing sensitive).
 */

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const secret = process.env.CRON_SECRET;
  if (secret) {
    const auth = req.headers.get("authorization");
    if (auth !== `Bearer ${secret}`) {
      return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
    }
  }

  const backendUrl = process.env.BACKEND_URL?.trim();
  if (!backendUrl) {
    return NextResponse.json(
      { ok: false, error: "backend_not_configured" },
      { status: 503 }
    );
  }

  const started = Date.now();
  try {
    const res = await fetch(`${backendUrl.replace(/\/$/, "")}/ready`, {
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
    const latencyMs = Date.now() - started;
    let detail: unknown = null;
    try {
      detail = await res.json();
    } catch {
      detail = null;
    }
    return NextResponse.json(
      {
        ok: res.ok,
        backendStatus: res.status,
        latencyMs,
        detail,
        checkedAt: new Date().toISOString(),
      },
      { status: res.ok ? 200 : 502 }
    );
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        error: "backend_unreachable",
        message: error instanceof Error ? error.message : String(error),
        latencyMs: Date.now() - started,
        checkedAt: new Date().toISOString(),
      },
      { status: 502 }
    );
  }
}
