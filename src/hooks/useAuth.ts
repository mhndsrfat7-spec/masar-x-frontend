"use client";

import { useCallback, useEffect } from "react";
import { useAuthStore } from "@/store/authStore";
import { authApi, isDemoMode, normalizeUserProfile } from "@/lib/api/services";
import type { AccountType, AuthSession, UserProfile } from "@/types/api";
import { ApiClientError } from "@/lib/api/client";
import { useRouterStore } from "@/store/routerStore";
import { tStatic } from "@/i18n";
import { enablePushAfterLogin } from "@/lib/push";

/** UI-friendly alias — convert from MERCHANT/INDIVIDUAL to merchant/customer. */
export type UiAccountType = "merchant" | "customer";

export function toUiType(t?: AccountType | string | null): UiAccountType {
  const v = String(t ?? "").toUpperCase();
  return v === "INDIVIDUAL" || v === "CUSTOMER" ? "customer" : "merchant";
}

export function toApiType(t: UiAccountType): AccountType {
  return t === "customer" ? "INDIVIDUAL" : "MERCHANT";
}

export function useAuth() {
  const session = useAuthStore((s) => s.session);
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const setSession = useAuthStore((s) => s.setSession);
  const setUser = useAuthStore((s) => s.setUser);
  const clear = useAuthStore((s) => s.clear);
  const update = useAuthStore((s) => s.update);
  const navigate = useRouterStore((s) => s.navigate);
  const pendingRoute = useRouterStore((s) => s.pendingRoute);
  const setPendingRoute = useRouterStore((s) => s.setPendingRoute);

  const token = session?.accessToken ?? null;

  // On first mount: drop any leftover demo/phantom session so a returning user
  // with a stale or expired token does not land on a blank dashboard. Demo
  // tokens are only valid in demo mode; in real mode they must never survive.
  useEffect(() => {
    if (!hydrated) return;
    if (!isDemoMode() && session?.accessToken?.startsWith("demo-")) {
      clear();
    }
  }, [hydrated, session, clear]);

  // Fetch current user when token changes.
  useEffect(() => {
    let cancelled = false;
    if (token && !user) {
      authApi
        .me(token)
        .then((u) => {
          if (!cancelled) setUser(u);
        })
        .catch((err) => {
          // If the access token is rejected (expired / revoked) and the
          // refresh cookie can't renew it, the client already retried once.
          // A 401 here means we cannot recover — clear the session so the
          // router sends the user back to login instead of rendering an
          // empty dashboard forever.
          if (err instanceof ApiClientError && err.status === 401) {
            clear();
          }
        });
    }
    return () => {
      cancelled = true;
    };
  }, [token, user, setUser, clear]);

  const requestOtp = useCallback(
    (phone: string, accountType: UiAccountType) => {
      return authApi.requestOtp(phone, toApiType(accountType));
    },
    []
  );

  const acceptSession = useCallback(
    (resp: AuthSession, phone: string, accountType: UiAccountType) => {
      const accessToken = resp.accessToken;
      if (!accessToken) {
        throw new ApiClientError({
          status: 500,
          code: "no_token",
          message: tStatic("auth.errors.noAccessTokenReceived"),
        });
      }
      const apiAccountType = resp.accountType ?? toApiType(accountType);
      setSession({
        accessToken,
        refreshToken: resp.refreshToken,
        accountType: apiAccountType,
        phone: resp.phone ?? phone,
      });
      // Normalize the nested user envelope (OTP verify / login return
      // { user: { user, store, wallet } }) so the store holds a flat profile
      // with store + nationalId + city instead of the raw nested blob.
      const profile = normalizeUserProfile(resp);
      setUser({
        ...profile,
        phone: profile.phone ?? resp.phone ?? phone,
        accountType: profile.accountType ?? apiAccountType,
      });
      const destination = pendingRoute;
      setPendingRoute(null);
      navigate(destination?.route ?? "dashboard", destination?.params);
      // Request notification permission + subscribe to Web Push right after
      // login. This is fire-and-forget: it never blocks navigation and never
      // throws into the login flow. The user can always change their choice
      // later from the notifications dropdown. We delay slightly so the SW
      // registration has time to settle on first load.
      const accessTokenValue = accessToken;
      setTimeout(() => {
        enablePushAfterLogin(accessTokenValue).catch(() => {
          /* silent — push is a non-critical enhancement */
        });
      }, 1500);
      return resp;
    },
    [setSession, setUser, navigate, pendingRoute, setPendingRoute]
  );

  const verifyOtp = useCallback(
    async (phone: string, code: string, accountType: UiAccountType) => {
      const resp = await authApi.verifyOtp(phone, code, toApiType(accountType));
      return acceptSession(resp as AuthSession, phone, accountType);
    },
    [acceptSession]
  );

  /**
   * Uses the real password-login contract when the backend has deployed it.
   * For backward compatibility only, an explicitly missing/unavailable route
   * falls back to the existing OTP flow; invalid credentials never do.
   */
  const loginWithPassword = useCallback(
    async (phone: string, password: string, accountType: UiAccountType) => {
      if (isDemoMode()) {
        const resp = await authApi.login({ phone, password, accountType: toApiType(accountType) });
        return acceptSession(resp, phone, accountType);
      }
      try {
        const resp = await authApi.login({ phone, password, accountType: toApiType(accountType) });
        return acceptSession(resp, phone, accountType);
      } catch (error) {
        const missingPasswordEndpoint = error instanceof ApiClientError &&
          (error.status === 404 || error.status === 405 || error.status === 501 || error.code === "PASSWORD_LOGIN_NOT_CONFIGURED");
        if (!missingPasswordEndpoint) throw error;
        await authApi.requestOtp(phone, toApiType(accountType));
        throw new ApiClientError({
          status: 202,
          code: "OTP_REQUIRED",
          message: tStatic("auth.errors.passwordLoginNotEnabledFallback"),
        });
      }
    },
    [acceptSession]
  );

  const logout = useCallback(async () => {
    if (token) {
      try {
        await authApi.logout(token);
      } catch {
        /* ignore */
      }
    }
    clear();
    navigate("login");
  }, [token, clear, navigate]);

  const completeProfile = useCallback(
    async (patch: Partial<UserProfile>) => {
      if (!token) throw new Error("not_authenticated");
      // authApi.updateMe already normalizes the merged user+store response,
      // so what we persist in the store is flat and complete (no field loss).
      const updated = await authApi.updateMe(token, patch);
      update(normalizeUserProfile(updated));
      return updated;
    },
    [token, update]
  );

  return {
    session,
    user,
    token,
    hydrated,
    isAuthenticated: !!session?.accessToken,
    accountType: toUiType(session?.accountType),
    requestOtp,
    verifyOtp,
    loginWithPassword,
    logout,
    completeProfile,
  };
}
