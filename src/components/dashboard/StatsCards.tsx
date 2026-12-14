"use client";

import {
  Package,
  Truck,
  CheckCircle2,
  Clock,
  TrendingUp,
  Banknote,
  type LucideIcon,
} from "lucide-react";
import { Card, CardContent } from "@/components/ui/card";
import { cn } from "@/lib/utils";
import { formatSAR, halToSar } from "@/lib/format";
import { useTranslation } from "@/i18n";
import type { ShipmentStats } from "@/types/api";

interface StatsCardsProps {
  stats: ShipmentStats | null;
  loading?: boolean;
}

interface StatItem {
  label: string;
  mobileLabel: string;
  value: number;
  icon: LucideIcon;
  color: string;
  bg: string;
  /** Solid accent strip color (top bar on mobile tiles) */
  accent: string;
  isMoney?: boolean;
}

/**
 * StatsCards — 6 status cards arranged in a 2×3 grid (`grid-cols-3`) on
 * mobile (two rows of three tiles) and a single sleek row (`grid-cols-6`) on
 * desktop.
 *
 * Mobile tiles use a soft rounded surface with a colored top accent strip and
 * a square icon chip (no circles), with comfortable spacing so the icons are
 * never cramped. All values and labels are preserved exactly — only the visual
 * treatment changes.
 */
export function StatsCards({ stats, loading }: StatsCardsProps) {
  const { t, dir, locale } = useTranslation();

  const total = stats?.total ?? 0;
  const inTransit =
    (stats?.inTransit ?? stats?.in_transit ?? 0) +
    (stats?.processing ?? 0);
  const delivered = stats?.delivered ?? 0;
  const pending = stats?.pending ?? 0;
  const totalValue = stats?.totalValueHal
    ? halToSar(stats.totalValueHal)
    : stats?.totalValue ?? 0;
  const codCollected = stats?.codCollected ?? 0;

  const items: StatItem[] = [
    {
      label: t("dashboard.stats.totalShipments"),
      mobileLabel: t("dashboard.stats.totalShort"),
      value: total,
      icon: Package,
      color: "text-emerald-600 dark:text-emerald-300",
      bg: "bg-emerald-50 dark:bg-emerald-500/10",
      accent: "bg-emerald-500",
    },
    {
      label: t("dashboard.stats.inTransit"),
      mobileLabel: t("dashboard.stats.inTransitShort"),
      value: inTransit,
      icon: Truck,
      color: "text-blue-600 dark:text-blue-300",
      bg: "bg-blue-50 dark:bg-blue-500/10",
      accent: "bg-blue-500",
    },
    {
      label: t("dashboard.stats.delivered"),
      mobileLabel: t("dashboard.stats.deliveredShort"),
      value: delivered,
      icon: CheckCircle2,
      color: "text-teal-600 dark:text-teal-300",
      bg: "bg-teal-50 dark:bg-teal-500/10",
      accent: "bg-teal-500",
    },
    {
      label: t("dashboard.stats.processing"),
      mobileLabel: t("dashboard.stats.processingShort"),
      value: pending,
      icon: Clock,
      color: "text-amber-600 dark:text-amber-300",
      bg: "bg-amber-50 dark:bg-amber-500/10",
      accent: "bg-amber-500",
    },
    {
      label: t("dashboard.stats.shipmentsValue"),
      mobileLabel: t("dashboard.stats.shipmentsValueShort"),
      value: totalValue,
      icon: TrendingUp,
      color: "text-purple-600 dark:text-purple-300",
      bg: "bg-purple-50 dark:bg-purple-500/10",
      accent: "bg-purple-500",
      isMoney: true,
    },
    {
      label: t("dashboard.stats.codCollected"),
      mobileLabel: t("dashboard.stats.codCollectedShort"),
      value: codCollected,
      icon: Banknote,
      color: "text-rose-600 dark:text-rose-300",
      bg: "bg-rose-50 dark:bg-rose-500/10",
      accent: "bg-rose-500",
      isMoney: true,
    },
  ];

  const numberLocale = locale === "en" ? "en-US" : "ar-SA";

  return (
    <div
      dir={dir}
      className="grid grid-cols-3 gap-2 sm:gap-2.5 lg:grid-cols-6 lg:gap-3"
    >
      {items.map((it) => {
        const Icon = it.icon;
        return (
          <Card
            key={it.label}
            className={cn(
              "masar-stat-card overflow-hidden transition-all",
              // Desktop (sm+): a real card surface
              "sm:border sm:bg-card sm:rounded-xl sm:shadow-card-soft sm:hover:shadow-card-hover sm:hover:-translate-y-0.5",
              // Mobile: NO card surface on the wrapper — the inner tile IS the
              // card. This avoids a "card inside a card" with double padding.
              "border-0 bg-transparent shadow-none rounded-none sm:p-0"
            )}
          >
            <CardContent className="p-0 sm:p-3">
              {/* ===== MOBILE TILE (hidden on sm+) — this is the ONLY card on mobile ===== */}
              <div className="sm:hidden relative flex h-full flex-col gap-1.5 rounded-xl border border-border bg-card p-2.5 overflow-hidden">
                {/* Colored top accent strip */}
                <span
                  className={cn(
                    "absolute inset-x-0 top-0 h-1",
                    it.accent
                  )}
                  aria-hidden="true"
                />
                <div className="flex items-center justify-between mt-0.5">
                  <div
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-lg",
                      it.bg
                    )}
                  >
                    <Icon className={cn("h-3.5 w-3.5", it.color)} />
                  </div>
                  <span
                    className={cn("h-1.5 w-1.5 rounded-full", it.accent)}
                    aria-hidden="true"
                  />
                </div>
                <div>
                  {loading ? (
                    <div className="shimmer h-4 w-11 rounded" />
                  ) : (
                    <p
                      className={cn(
                        "font-extrabold text-foreground tabular-nums leading-tight",
                        it.isMoney ? "text-sm" : "text-lg"
                      )}
                      dir={it.isMoney ? "ltr" : undefined}
                    >
                      {it.isMoney
                        ? formatSAR(Number(it.value) || 0, {
                            withSymbol: false,
                          })
                        : new Intl.NumberFormat(numberLocale).format(
                            Number(it.value) || 0
                          )}
                    </p>
                  )}
                  <p className="text-[10px] font-medium text-muted-foreground leading-tight mt-0.5">
                    {it.mobileLabel}
                  </p>
                </div>
              </div>

              {/* ===== DESKTOP TILE (hidden below sm, unchanged) ===== */}
              <div className="hidden sm:flex flex-col items-center justify-center text-center">
                <div
                  className={cn(
                    "flex h-8 w-8 items-center justify-center rounded-lg mb-1.5 shrink-0",
                    it.bg,
                    it.color
                  )}
                >
                  <Icon className="h-4 w-4" />
                </div>

                <p className="text-[11px] font-medium text-muted-foreground leading-tight truncate w-full mb-0.5">
                  {it.label}
                </p>

                {loading ? (
                  <div className="shimmer h-5 w-14 rounded mx-auto" />
                ) : (
                  <p
                    className={cn(
                      "text-sm lg:text-base font-extrabold text-foreground tabular-nums leading-tight truncate w-full",
                      it.isMoney && "text-xs lg:text-sm"
                    )}
                    dir={it.isMoney ? "ltr" : undefined}
                  >
                    {it.isMoney
                      ? formatSAR(Number(it.value) || 0, {
                          withSymbol: false,
                        })
                      : new Intl.NumberFormat(numberLocale).format(
                          Number(it.value) || 0
                        )}
                    {it.isMoney && (
                      <span className="inline text-[10px] font-normal text-muted-foreground ms-0.5">
                        {t("common.sar")}
                      </span>
                    )}
                  </p>
                )}
              </div>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
