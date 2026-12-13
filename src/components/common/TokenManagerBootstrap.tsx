"use client";

import { useEffect } from "react";
import { useAuthStore } from "@/store/authStore";
import { authApi } from "@/lib/api/services";
import { setTokenManager } from "@/lib/api/client";

/**
 * Wires the runtime TokenManager into the apiClient exactly once on the client.
 *
 * The apiClient stays framework-agnostic (no Zustand import) so it can be used
 * from anywhere; this bootstrap is the single bridge that lets it:
 *   - read the current access token from the persisted auth store
 *   - call POST /auth/refresh (via the proxy + the refresh cookie) to rotate it
 *   - persist the rotated token back into the store
 *
 * Mounted once in the root layout, right next to ServiceWorkerRegistration.
 */
export function TokenManagerBootstrap() {
  useEffect(() => {
    setTokenManager({
      getAccessToken: () => useAuthStore.getState().session?.accessToken ?? null,
      refresh: async () => {
        const current = useAuthStore.getState().session?.accessToken;
        if (!current) throw new Error("no_session_to_refresh");
        const res = await authApi.refresh(current);
        if (!res?.accessToken) throw new Error("refresh_returned_no_token");
        return res.accessToken;
      },
      applyRefreshedToken: (accessToken, refreshToken) => {
        const prev = useAuthStore.getState().session;
        useAuthStore.getState().setSession(
          prev
            ? {
                ...prev,
                accessToken,
                refreshToken: refreshToken ?? prev.refreshToken,
                expiresAt: Date.now() + 15 * 60 * 1000,
              }
            : {
                accessToken,
                refreshToken,
                accountType: "MERCHANT",
              }
        );
      },
      // When the refresh cookie is gone/expired and the access token can no
      // longer be rotated, wipe the persisted session so AppRouter routes the
      // user back to login instead of leaving them on a blank dashboard.
      onAuthFailure: () => {
        useAuthStore.getState().clear();
      },
    });
    return () => {
      // Clear on unmount only — the singleton survives navigation/HMR.
    };
  }, []);

  return null;
}
