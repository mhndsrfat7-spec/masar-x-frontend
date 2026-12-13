import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // `standalone` is required for the Docker/self-host bundle (Dockerfile runs
  // .next/standalone/server.js). Vercel builds its own output and ignores this,
  // but we skip it there anyway so `next build` stays 100% stock on Vercel.
  ...(process.env.VERCEL ? {} : { output: "standalone" }),
  experimental: {
    agentUpgrade: "security",
  },
  reactStrictMode: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Security headers for a payments-adjacent PWA. HSTS only takes
          // effect over HTTPS (Vercel); harmless on plain-HTTP dev preview.
          {
            key: "Strict-Transport-Security",
            value: "max-age=63072000; includeSubDomains; preload",
          },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "SAMEORIGIN" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=(self)",
          },
        ],
      },
      {
        // Service worker + manifest must never be cached long.
        source: "/sw.js",
        headers: [
          { key: "Cache-Control", value: "no-cache, no-store, must-revalidate" },
        ],
      },
      {
        source: "/manifest.webmanifest",
        headers: [
          { key: "Cache-Control", value: "public, max-age=3600" },
        ],
      },
    ];
  },
};

export default nextConfig;
