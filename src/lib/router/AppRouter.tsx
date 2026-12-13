"use client";

import { useEffect, useState, useSyncExternalStore } from "react";
import { useRouterStore, type RouteName, type RouteParams } from "@/store/routerStore";
import { useAuthStore } from "@/store/authStore";
import { useTranslation } from "@/i18n";
import { isMobileOrPwaEnvironment } from "@/lib/deviceDetect";
import { SplashScreen, splashAlreadyDone } from "@/components/auth/SplashScreen";
import { OnboardingScreens, onboardingAlreadySeen } from "@/components/auth/OnboardingScreens";
import { LandingPage } from "@/components/pages/LandingPage";

interface AppRouterProps {
  /** Render the auth routes (login/register). */
  authRoutes: React.ReactNode;
  /** Render the dashboard routes. */
  dashboardRoutes: React.ReactNode;
  /** Fallback while checking initial auth. */
  loadingFallback?: React.ReactNode;
}

/** Routes that belong to the authenticated app (never shown when logged out). */
const DASHBOARD_ROUTES: RouteName[] = [
  "dashboard",
  "shipments",
  "shipment-details",
  "create-shipment",
  "wallet",
  "address-book",
  "address-lookup",
  "weight-disputes",
  "carriers",
  "integrations",
  "customers",
  "invoices",
  "tracking",
  "notifications",
  "profile",
  "settings",
];

/** Routes that belong to the logged-out entry experience. */
const ENTRY_ROUTES: RouteName[] = ["landing", "splash", "onboarding", "login", "register"];

function subscribeToDeviceMode(onChange: () => void) {
  const viewport = window.matchMedia("(max-width: 767px)");
  const standalone = window.matchMedia("(display-mode: standalone)");
  viewport.addEventListener("change", onChange);
  standalone.addEventListener("change", onChange);
  return () => {
    viewport.removeEventListener("change", onChange);
    standalone.removeEventListener("change", onChange);
  };
}

/**
 * Top-level router.
 *
 * Decides between three experiences based on auth + device:
 *
 *  1. Authenticated  → dashboard routes (the authenticated app).
 *  2. Logged out, desktop web (>= 768px browser) → branded landing page.
 *  3. Logged out, mobile / installed PWA → splash (1.6s) → onboarding (first
 *     run only) → login.
 *
 * The previous version forced every logged-out visitor onto the login card,
 * which on desktop felt abrupt and on mobile skipped the branded entry. It
 * also let a stale/expired token render a blank dashboard: we now treat a
 * missing user after hydration as logged-out and route to the entry flow.
 */
export function AppRouter({ authRoutes, dashboardRoutes }: AppRouterProps) {
  const route = useRouterStore((s) => s.route);
  const navigate = useRouterStore((s) => s.navigate);
  const setPendingRoute = useRouterStore((s) => s.setPendingRoute);
  const session = useAuthStore((s) => s.session);
  const user = useAuthStore((s) => s.user);
  const hydrated = useAuthStore((s) => s.hydrated);
  const { t } = useTranslation();

  const isAuthenticated = !!session?.accessToken;
  // Use an external-store subscription so viewport/PWA mode updates without
  // a synchronous setState effect after the first render.
  const isMobile = useSyncExternalStore(
    subscribeToDeviceMode,
    isMobileOrPwaEnvironment,
    () => false
  );
  const [mobilePhase, setMobilePhase] = useState<"splash" | "onboarding" | "login">(
    () => (splashAlreadyDone() ? (onboardingAlreadySeen() ? "login" : "onboarding") : "splash")
  );

  // ── Boot watchdog ──────────────────────────────────────────────────────────
  // No matter what happens to hydration (corrupted localStorage, a crashed
  // effect, an aborted script), the user must never stay stuck on the boot
  // screen forever. After 8s we force-proceed as a logged-out visitor; if the
  // session later rehydrates, the routing guards above will re-run and send an
  // authenticated user into the app.
  const [bootExpired, setBootExpired] = useState(false);
  useEffect(() => {
    if (hydrated) return;
    const id = setTimeout(() => setBootExpired(true), 8000);
    return () => clearTimeout(id);
  }, [hydrated]);

  // PWA shortcuts and external deep links use `/?route=...`. Preserve a
  // protected destination until sign-in, then resume it instead of dropping
  // every shortcut onto the dashboard.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const requested = query.get("route") as RouteName | null;
    if (!requested || !DASHBOARD_ROUTES.includes(requested)) return;

    const params: RouteParams = {};
    const trackingNumber = query.get("trackingNumber");
    const id = query.get("id");
    if (trackingNumber) params.trackingNumber = trackingNumber;
    if (id) params.id = id;

    if (isAuthenticated) {
      if (route !== requested) navigate(requested, params);
    } else {
      setPendingRoute({ route: requested, params });
    }
  }, [isAuthenticated, navigate, route, setPendingRoute]);

  // ── Routing guards ───────────────────────────────────────────────────────
  useEffect(() => {
    if (!hydrated) return;

    // 1) Authenticated user on an entry route → go to the app.
    if (isAuthenticated && ENTRY_ROUTES.includes(route)) {
      navigate("dashboard");
      return;
    }
    // 2) Authenticated user on a dashboard route → fine, stay.
    if (isAuthenticated && DASHBOARD_ROUTES.includes(route)) {
      return;
    }
    // 3) Logged-out user inside the app → send to the entry flow.
    if (!isAuthenticated && DASHBOARD_ROUTES.includes(route)) {
      navigate(isMobile ? (splashAlreadyDone() ? (onboardingAlreadySeen() ? "login" : "onboarding") : "splash") : "landing");
      return;
    }
    // 4) Logged-out user already on an entry route → keep, but make sure
    //    desktop visitors are on landing and mobile visitors are on the
    //    splash→onboarding→login flow.
    if (!isAuthenticated) {
      if (isMobile) {
        if (route === "landing") {
          navigate(splashAlreadyDone() ? (onboardingAlreadySeen() ? "login" : "onboarding") : "splash");
        }
      } else {
        // Desktop: anything other than login/register should be the landing.
        if (route !== "login" && route !== "register") {
          navigate("landing");
        }
      }
    }
  }, [hydrated, isAuthenticated, route, navigate, isMobile]);

  // ── Loading ──────────────────────────────────────────────────────────────
  if (!hydrated && !bootExpired) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-cream-gradient">
        <div className="flex flex-col items-center gap-3 text-muted-foreground">
          <div className="h-10 w-10 rounded-full border-4 border-primary/20 border-t-primary animate-spin" />
          <p className="text-sm">{t("common.loadingApp")}</p>
        </div>
      </div>
    );
  }

  // ── Authenticated → app ──────────────────────────────────────────────────
  if (isAuthenticated) {
    return <>{dashboardRoutes}</>;
  }

  // ── Mobile / PWA entry flow ──────────────────────────────────────────────
  if (isMobile) {
    // Splash plays first (once per session), then onboarding (once ever),
    // then login. Each phase navigates to the next when it finishes.
    if (route === "splash" || (!splashAlreadyDone() && (route === "login" || route === "onboarding"))) {
      return (
        <SplashScreen
          onDone={() => {
            setMobilePhase(onboardingAlreadySeen() ? "login" : "onboarding");
            navigate(onboardingAlreadySeen() ? "login" : "onboarding");
          }}
        />
      );
    }
    if (route === "onboarding" || (!onboardingAlreadySeen() && mobilePhase === "onboarding")) {
      return <OnboardingScreens onDone={() => navigate("login")} />;
    }
    return <>{authRoutes}</>;
  }

  // ── Desktop entry: landing (unless the visitor explicitly chose login/register) ──
  if (route === "login" || route === "register") {
    return <>{authRoutes}</>;
  }
  return <LandingPage />;
}

export type { RouteName };
