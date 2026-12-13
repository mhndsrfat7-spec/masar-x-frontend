"use client";

import { Topbar, BottomNav } from "./Sidebar";
import { useRouterStore, type RouteName } from "@/store/routerStore";
import { ProfileRestrictionBanner } from "@/components/common/ProfileRestrictionBanner";
import { useTranslation } from "@/i18n";

/**
 * Dashboard layout — top bar only (NO sidebar).
 *
 * Desktop: horizontal top bar with centered inline nav items and smart overflow menu.
 * Mobile: compact top bar + bottom navigation (5 buttons).
 */
export function DashboardLayout({ children }: { children: React.ReactNode }) {
  const route = useRouterStore((s) => s.route);
  const { t, dict } = useTranslation();

  // These pages render their own primary heading, so repeating the route title
  // in the mobile top bar creates two visible headings on the same screen.
  const routesWithContentHeading = new Set<RouteName>([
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
    "more",
  ]);

  const title =
    dict.routes[route as RouteName] ?? t("common.brandName");

  return (
    <div className="min-h-screen flex flex-col bg-background overflow-x-hidden">
      <Topbar title={title} showMobileTitle={!routesWithContentHeading.has(route)} />
      <ProfileRestrictionBanner />

      <main className="flex-1 overflow-y-auto pb-[calc(4rem+env(safe-area-inset-bottom))] lg:pb-0">
        <div className="mx-auto w-full max-w-7xl p-4 sm:p-6 lg:p-8">
          {children}
        </div>
      </main>

      {/* Bottom navigation — mobile only */}
      <BottomNav />
    </div>
  );
}
