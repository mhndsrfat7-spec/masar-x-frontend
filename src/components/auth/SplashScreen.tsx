"use client";

import { useEffect, useState } from "react";
import { LogoMark } from "@/components/brand/Logo";

const SPLASH_KEY = "masarx-splash-done";
const SPLASH_MS = 1600;

/**
 * Mobile / PWA splash screen.
 *
 * Shown once per browser session (gated by sessionStorage) before the auth
 * flow. A 1.6 s branded animation gives the app a polished native feel while
 * the auth store hydrates and the router decides where to go next.
 */
export function SplashScreen({ onDone }: { onDone?: () => void }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const start = performance.now();
    let raf = 0;
    const tick = (now: number) => {
      const pct = Math.min(100, ((now - start) / SPLASH_MS) * 100);
      setProgress(pct);
      if (pct < 100) {
        raf = requestAnimationFrame(tick);
      } else {
        try {
          window.sessionStorage.setItem(SPLASH_KEY, "1");
        } catch {
          // ignore storage errors (private mode)
        }
        onDone?.();
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [onDone]);

  return (
    <div className="fixed inset-0 z-50 flex flex-col items-center justify-center bg-gradient-to-b from-[#241610] via-[#181210] to-[#101113] text-white">
      {/* Decorative soft glow */}
      <div className="pointer-events-none absolute -top-24 -end-24 h-72 w-72 rounded-full bg-[#FF8748]/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-32 -start-24 h-80 w-80 rounded-full bg-[#FFA26B]/10 blur-3xl" />

      <div className="relative flex flex-col items-center gap-6">
        {/* Official MW logo mark with subtle float-in */}
        <div className="animate-[masarx-splash-pop_700ms_ease-out]">
          <LogoMark size={72} />
        </div>

        <div className="flex flex-col items-center gap-1.5">
          <h1 className="text-2xl font-extrabold tracking-tight">مسار إكس</h1>
          <p className="text-xs font-medium tracking-[0.25em] text-white/70">
            MASAR X
          </p>
        </div>

        {/* Loading bar */}
        <div className="mt-2 h-1 w-40 overflow-hidden rounded-full bg-white/20">
          <div
            className="h-full rounded-full bg-[#FF8748] transition-[width] duration-100 ease-linear"
            style={{ width: `${progress}%` }}
          />
        </div>
      </div>

      <p className="absolute bottom-8 text-[11px] text-white/60">
        منصة الشحن واللوجستيات الذكية
      </p>

      <style>{`
        @keyframes masarx-splash-pop {
          0% { transform: scale(0.6); opacity: 0; }
          60% { transform: scale(1.06); opacity: 1; }
          100% { transform: scale(1); opacity: 1; }
        }
      `}</style>
    </div>
  );
}

/** Whether the splash already played this browser session. */
export function splashAlreadyDone(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.sessionStorage.getItem(SPLASH_KEY) === "1";
  } catch {
    return false;
  }
}
