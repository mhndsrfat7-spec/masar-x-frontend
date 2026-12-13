import { NextRequest, NextResponse } from "next/server";

/**
 * Universal API proxy.
 * Forwards all /api/proxy/<path> requests to the Masar X backend.
 * This bypasses browser CORS and keeps the backend base URL server-side.
 */

const BACKEND_URL = process.env.BACKEND_URL?.trim();

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function rewriteSetCookiePath(cookieHeader: string): string {
  // Backend sets `Path=/api/v1/auth` on `mtj_refresh`. Because browser requests
  // travel through `/api/proxy/api/v1/auth/*`, rewrite the cookie Path so the
  // browser attaches `mtj_refresh` on `/api/proxy/api/v1/auth/refresh` & `logout`.
  return cookieHeader.replace(/Path=\/api\/v1/gi, "Path=/api/proxy/api/v1");
}

async function handler(
  req: NextRequest,
  ctx: { params: Promise<{ path?: string[] }> }
) {
  const params = await ctx.params;
  const pathSegments = params.path ?? [];
  const path = pathSegments.join("/");
  if (!path) {
    return NextResponse.json(
      { ok: false, error: "missing_path" },
      { status: 400 }
    );
  }

  if (!BACKEND_URL) {
    return NextResponse.json(
      { ok: false, error: "backend_not_configured", message: "BACKEND_URL غير مضبوط على الخادم" },
      { status: 503 }
    );
  }

  let backendBase: URL;
  try {
    backendBase = new URL(BACKEND_URL);
  } catch {
    return NextResponse.json(
      { ok: false, error: "invalid_backend_url" },
      { status: 500 }
    );
  }

  if (process.env.NODE_ENV === "production" && backendBase.protocol !== "https:") {
    // Do not forward bearer tokens or session cookies over cleartext in a
    // production deployment. Fail closed instead of merely logging a warning.
    console.error("[proxy] Refusing insecure backend transport in production.");
    return NextResponse.json(
      { ok: false, error: "secure_backend_required" },
      { status: 503 }
    );
  }

  // Tolerate BACKEND_URL configured either as "http://169.58.114.92:8083" OR
  // "http://169.58.114.92:8083/api/v1" without doubling "/api/v1/api/v1".
  const normalizedBase = backendBase
    .toString()
    .replace(/\/+$/, "")
    .replace(/\/api\/v1$/i, "");

  const url = new URL(req.url);
  const target = new URL(`${normalizedBase}/${path}${url.search}`);

  const headers = new Headers();
  const skip = new Set([
    "host",
    "connection",
    "content-length",
    "transfer-encoding",
    "keep-alive",
    "upgrade",
    "proxy-connection",
    "te",
    "trailer",
  ]);
  req.headers.forEach((v, k) => {
    if (!skip.has(k.toLowerCase())) headers.set(k, v);
  });

  const init: RequestInit & { duplex?: "half" } = {
    method: req.method,
    headers,
    duplex: "half",
  };

  if (!["GET", "HEAD"].includes(req.method)) {
    init.body = req.body as unknown as BodyInit;
  }

  try {
    const upstream = await fetch(target.toString(), init);
    const respHeaders = new Headers();
    const setCookies =
      typeof (upstream.headers as unknown as { getSetCookie?: () => string[] }).getSetCookie === "function"
        ? (upstream.headers as unknown as { getSetCookie: () => string[] }).getSetCookie()
        : [];

    upstream.headers.forEach((v, k) => {
      const lk = k.toLowerCase();
      if (lk === "set-cookie") {
        if (setCookies.length === 0) {
          respHeaders.append("set-cookie", rewriteSetCookiePath(v));
        }
        return;
      }
      if (
        ![
          "content-encoding",
          "content-length",
          "transfer-encoding",
          "connection",
          "keep-alive",
        ].includes(lk)
      ) {
        respHeaders.set(k, v);
      }
    });

    for (const sc of setCookies) {
      respHeaders.append("set-cookie", rewriteSetCookiePath(sc));
    }

    if (!respHeaders.has("content-type")) {
      respHeaders.set("content-type", "application/json");
    }
    const body = await upstream.arrayBuffer();
    return new NextResponse(body, {
      status: upstream.status,
      headers: respHeaders,
    });
  } catch (err) {
    const errorName = err instanceof Error ? err.name : "UnknownError";
    // Keep network addresses and low-level runtime details in server logs only.
    console.error(`[proxy] Upstream request failed (${errorName}).`);
    return NextResponse.json(
      {
        ok: false,
        error: "proxy_error",
        message: "تعذر الاتصال بالخدمة الآن. يرجى المحاولة لاحقًا.",
      },
      { status: 502 }
    );
  }
}

export const GET = handler;
export const POST = handler;
export const PUT = handler;
export const PATCH = handler;
export const DELETE = handler;
export const OPTIONS = handler;
