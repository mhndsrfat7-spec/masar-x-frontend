"use client";

import {
  User,
  MapPin,
  Scale,
  Users,
  FileText,
  Network,
  Bell,
  Globe,
  ChevronLeft,
  LogOut,
  UserCircle,
  Truck,
  ScanSearch,
} from "lucide-react";
import { useRouterStore, type RouteName } from "@/store/routerStore";
import { useAuth } from "@/hooks/useAuth";
import { useTranslation } from "@/i18n";
import { isDemoMode } from "@/lib/api/services";
import { initials } from "@/lib/format";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Card, CardContent } from "@/components/ui/card";
import { LanguageSwitcher } from "@/components/common/LanguageSwitcher";
import { NotificationsDropdown } from "@/components/common/NotificationsDropdown";
import { cn } from "@/lib/utils";

interface MoreServiceItem {
  route: RouteName;
  label: string;
  desc: string;
  icon: typeof MapPin;
  /** Brand-orange tile tint to match the home-screen quick actions */
  tile: string;
  iconColor: string;
}

/**
 * MorePage — the "المزيد / More" destination reachable from the 5th slot of the
 * mobile bottom navigation. It surfaces the account profile plus the services
 * that do NOT fit on the compact mobile home screen (the home screen keeps
 * only the 4 primary quick actions), so nothing is lost — just reorganized.
 *
 * No data/logic changes: it only navigates to existing routes.
 */
export function MorePage() {
  const navigate = useRouterStore((s) => s.navigate);
  const { user, logout } = useAuth();
  const { t, dir, isRTL } = useTranslation();
  const role = String(user?.role ?? "").toUpperCase();
  const canManageIntegrations =
    isDemoMode() || role === "ADMIN" || role === "SUPER_ADMIN";

  // Services that are NOT part of the 4 primary mobile quick actions on the
  // home screen. They live here so the user can still reach every feature.
  const services: MoreServiceItem[] = [
    {
      route: "tracking",
      label: t("nav.items.trackShipment"),
      desc: t("nav.items.trackShipmentsDesc"),
      icon: Truck,
      tile: "bg-blue-50 dark:bg-blue-500/10",
      iconColor: "text-blue-600 dark:text-blue-300",
    },
    {
      route: "address-lookup",
      label: t("nav.items.shortAddressLookup"),
      desc: t("nav.items.shortAddressLookupDesc"),
      icon: ScanSearch,
      tile: "bg-amber-50 dark:bg-amber-500/10",
      iconColor: "text-amber-600 dark:text-amber-300",
    },
    {
      route: "weight-disputes",
      label: t("nav.items.weightDisputes"),
      desc: t("nav.items.weightDisputesDesc"),
      icon: Scale,
      tile: "bg-indigo-50 dark:bg-indigo-500/10",
      iconColor: "text-indigo-600 dark:text-indigo-300",
    },
    {
      route: "customers",
      label: t("nav.items.customersLog"),
      desc: t("nav.items.customersLogDesc"),
      icon: Users,
      tile: "bg-purple-50 dark:bg-purple-500/10",
      iconColor: "text-purple-600 dark:text-purple-300",
    },
    {
      route: "invoices",
      label: t("nav.items.invoices"),
      desc: t("nav.items.taxInvoicesDesc"),
      icon: FileText,
      tile: "bg-rose-50 dark:bg-rose-500/10",
      iconColor: "text-rose-600 dark:text-rose-300",
    },
    ...(canManageIntegrations
      ? [
          {
            route: "integrations" as RouteName,
            label: t("nav.items.integrationsHub"),
            desc: t("nav.items.integrationsHubDesc"),
            icon: Network,
            tile: "bg-cyan-50 dark:bg-cyan-500/10",
            iconColor: "text-cyan-600 dark:text-cyan-300",
          },
        ]
      : []),
  ];

  return (
    <div dir={dir} className="space-y-5">
      {/* Page heading */}
      <div className="flex flex-col gap-1">
        <h1 className="text-xl font-extrabold text-foreground tracking-tight">
          {t("dashboard.more.title")}
        </h1>
        <p className="text-xs text-muted-foreground">
          {t("dashboard.more.subtitle")}
        </p>
      </div>

      {/* Profile card */}
      <Card className="overflow-hidden border-border shadow-card-soft">
        <CardContent className="p-4 sm:p-5">
          <div className="flex items-center gap-3.5">
            <Avatar className="h-14 w-14 shrink-0 border-2 border-primary/20">
              <AvatarFallback className="bg-primary/10 text-primary text-lg font-bold">
                {initials(user?.name)}
              </AvatarFallback>
            </Avatar>
            <div className="flex-1 min-w-0">
              <p className="font-bold text-foreground truncate text-sm sm:text-base">
                {user?.name ?? t("nav.masarUser")}
              </p>
              <p className="text-xs text-muted-foreground truncate" dir="ltr">
                {user?.phone ?? ""}
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate("profile")}
              className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-primary px-4 py-2 text-xs font-bold text-primary-foreground shadow-sm transition-all hover:opacity-90 active:scale-95"
            >
              <UserCircle className="h-4 w-4" />
              <span className="hidden sm:inline">
                {t("dashboard.more.profileCard.cta")}
              </span>
              <span className="sm:hidden">
                {t("dashboard.more.profileCard.title")}
              </span>
            </button>
          </div>
        </CardContent>
      </Card>

      {/* Additional services */}
      <section>
        <h2 className="mb-2.5 text-sm font-bold text-foreground">
          {t("dashboard.more.servicesTitle")}
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {services.map((s) => {
            const Icon = s.icon;
            return (
              <button
                key={s.route}
                type="button"
                onClick={() => navigate(s.route)}
                className="group flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-3.5 text-start transition-all hover:border-primary/30 hover:shadow-card-hover active:scale-[0.99]"
              >
                <div
                  className={cn(
                    "flex h-11 w-11 shrink-0 items-center justify-center rounded-xl transition-transform group-hover:scale-105",
                    s.tile
                  )}
                >
                  <Icon className={cn("h-5 w-5", s.iconColor)} />
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-foreground truncate">
                    {s.label}
                  </p>
                  <p className="text-[11px] text-muted-foreground truncate mt-0.5">
                    {s.desc}
                  </p>
                </div>
                <ChevronLeft
                  className={cn(
                    "h-4 w-4 shrink-0 text-muted-foreground transition-transform",
                    isRTL ? "" : "rotate-180"
                  )}
                />
              </button>
            );
          })}
        </div>
      </section>

      {/* Settings & notifications */}
      <section>
        <h2 className="mb-2.5 text-sm font-bold text-foreground">
          {t("dashboard.more.settingsTitle")}
        </h2>
        <Card className="overflow-hidden border-border shadow-card-soft">
          <CardContent className="p-0">
            {/* Notifications */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-amber-50 dark:bg-amber-500/10">
                <Bell className="h-5 w-5 text-amber-600 dark:text-amber-300" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {t("dashboard.more.settings.notifications")}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {t("dashboard.more.settings.notificationsDesc")}
                </p>
              </div>
              <NotificationsDropdown />
            </div>

            {/* Language */}
            <div className="flex items-center gap-3 px-4 py-3.5 border-b border-border">
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-blue-50 dark:bg-blue-500/10">
                <Globe className="h-5 w-5 text-blue-600 dark:text-blue-300" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {t("dashboard.more.settings.language")}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {t("dashboard.more.settings.languageDesc")}
                </p>
              </div>
              <LanguageSwitcher variant="topbar" />
            </div>

            {/* Profile shortcut */}
            <button
              type="button"
              onClick={() => navigate("profile")}
              className="flex w-full items-center gap-3 px-4 py-3.5 border-b border-border text-start transition-colors hover:bg-muted/40"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-primary/10">
                <User className="h-5 w-5 text-primary" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-foreground">
                  {t("dashboard.more.profileCard.title")}
                </p>
                <p className="text-[11px] text-muted-foreground truncate">
                  {t("dashboard.more.profileCard.desc")}
                </p>
              </div>
              <ChevronLeft
                className={cn(
                  "h-4 w-4 shrink-0 text-muted-foreground",
                  isRTL ? "" : "rotate-180"
                )}
              />
            </button>

            {/* Logout */}
            <button
              type="button"
              onClick={() => logout()}
              className="flex w-full items-center gap-3 px-4 py-3.5 text-start transition-colors hover:bg-destructive/5"
            >
              <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-destructive/10">
                <LogOut className="h-5 w-5 text-destructive rtl-flip" />
              </div>
              <div className="flex-1 min-w-0">
                <p className="text-sm font-semibold text-destructive">
                  {t("nav.logout")}
                </p>
              </div>
            </button>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
