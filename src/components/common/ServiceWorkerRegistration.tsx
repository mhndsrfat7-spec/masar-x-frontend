"use client";

import { useEffect } from "react";
import { toast } from "sonner";

/**
 * ServiceWorkerRegistration — registers /sw.js in production and surfaces a
 * non-intrusive "update available" prompt when a new version is downloaded.
 *
 * Update flow:
 *   1. The browser fires `updatefound` when a new SW is installing.
 *   2. When that new SW reaches the `installed` (waiting) state, we show a
 *      toast with an "تحديث / Update" button.
 *   3. Clicking it posts `SKIP_WAITING` to the waiting SW (sw.js already
 *      handles that message via `self.skipWaiting()`), then reloads once the
 *      new SW takes control (`controllerchange`).
 *
 * The SW deliberately caches ONLY the offline fallback (no financial data),
 * so this update flow is cheap and safe.
 */
export function ServiceWorkerRegistration() {
  useEffect(() => {
    if (process.env.NODE_ENV !== "production" || !("serviceWorker" in navigator)) {
      return;
    }

    let reloading = false;

    const onControllerChange = () => {
      // Avoid a reload loop: only reload once per activation.
      if (reloading) return;
      reloading = true;
      window.location.reload();
    };

    navigator.serviceWorker
      .register("/sw.js", { scope: "/" })
      .then((registration) => {
        // Fires when a new SW starts installing.
        registration.addEventListener("updatefound", () => {
          const newWorker = registration.installing;
          if (!newWorker) return;
          newWorker.addEventListener("statechange", () => {
            if (newWorker.state === "installed" && navigator.serviceWorker.controller) {
              // A new version is waiting to activate. Prompt the user.
              toast.info("تحديث متاح للتطبيق", {
                duration: 12000,
                action: {
                  label: "تحديث",
                  onClick: () => {
                    newWorker.postMessage("SKIP_WAITING");
                  },
                },
              });
            }
          });
        });
      })
      .catch((error) => {
        console.error("Service worker registration failed:", error);
      });

    navigator.serviceWorker.addEventListener("controllerchange", onControllerChange);

    return () => {
      navigator.serviceWorker.removeEventListener("controllerchange", onControllerChange);
    };
  }, []);

  return null;
}
