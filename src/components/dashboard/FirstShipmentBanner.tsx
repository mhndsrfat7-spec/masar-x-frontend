"use client";

import { Plus, ArrowLeft, MapPin, Package, ShieldCheck } from "lucide-react";
import { useRouterStore } from "@/store/routerStore";
import { useTranslation } from "@/i18n";
import { cn } from "@/lib/utils";

/**
 * FirstShipmentBanner — a full-width, responsive promotional strip shown on
 * the mobile home screen, right under the QuickActions grid. It guides a new
 * merchant through what "logistics / shipping" means here in 3 short steps,
 * with an inline SVG illustration and a prominent "Start your shipment" CTA.
 *
 * Hidden on desktop (lg:hidden) — the desktop hero already carries the CTA.
 * Pure presentational; no data, no API calls.
 */
export function FirstShipmentBanner() {
  const navigate = useRouterStore((s) => s.navigate);
  const { t, isRTL } = useTranslation();

  const steps = [
    { icon: Package, label: t("dashboard.firstShipmentBanner.steps.one") },
    { icon: MapPin, label: t("dashboard.firstShipmentBanner.steps.two") },
    { icon: ShieldCheck, label: t("dashboard.firstShipmentBanner.steps.three") },
  ];

  return (
    <section
      dir={isRTL ? "rtl" : "ltr"}
      className="masar-first-shipment lg:hidden relative overflow-hidden rounded-[1.5rem] border border-[#F0B98A]/30 bg-gradient-to-br from-[#FFF4EC] via-[#FFE8D6] to-[#FFD9BC] dark:from-[#2A1A12] dark:via-[#33201A] dark:to-[#3A2516]"
    >
      {/* Decorative soft glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-16 -end-10 h-44 w-44 rounded-full bg-[#FF8748]/25 blur-3xl"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-20 -start-12 h-48 w-48 rounded-full bg-[#C5D86D]/20 blur-3xl"
      />

      <div className="relative z-10 flex flex-col gap-3 p-4">
        {/* Top row: illustration + badge */}
        <div className="flex items-start justify-between gap-3">
          <span className="inline-flex items-center gap-1.5 rounded-full bg-[#DC622F] px-2.5 py-1 text-[10px] font-bold text-white shadow-sm">
            <span className="h-1.5 w-1.5 rounded-full bg-white/90" />
            {t("dashboard.firstShipmentBanner.badge")}
          </span>

          {/* Inline SVG illustration: truck + dashed route + pin */}
          <svg
            viewBox="0 0 120 64"
            className="h-12 w-20 shrink-0 rtl-flip"
            aria-hidden="true"
            fill="none"
            xmlns="http://www.w3.org/2000/svg"
          >
            {/* Dashed route */}
            <path
              d="M6 46 Q40 14 78 30 T114 24"
              stroke="#DC622F"
              strokeWidth="2.5"
              strokeLinecap="round"
              strokeDasharray="3 5"
              opacity="0.6"
            />
            {/* Origin pin */}
            <circle cx="8" cy="46" r="5" fill="#C5D86D" />
            <circle cx="8" cy="46" r="2.2" fill="#0F352E" />
            {/* Truck body */}
            <g>
              <rect x="52" y="28" width="44" height="22" rx="5" fill="#FFFFFF" stroke="#DC622F" strokeWidth="2.5" />
              <rect x="56" y="32" width="14" height="9" rx="2" fill="#FFE0CC" />
              <rect x="74" y="32" width="18" height="14" rx="2" fill="#FFF4EC" />
              {/* Cab */}
              <path d="M96 34 L108 34 L114 42 L114 50 L96 50 Z" fill="#FF8748" stroke="#DC622F" strokeWidth="2.5" strokeLinejoin="round" />
              <rect x="100" y="37" width="9" height="6" rx="1.5" fill="#FFF4EC" />
              {/* Wheels */}
              <circle cx="64" cy="52" r="5" fill="#0F352E" />
              <circle cx="64" cy="52" r="2" fill="#FFFFFF" />
              <circle cx="104" cy="52" r="5" fill="#0F352E" />
              <circle cx="104" cy="52" r="2" fill="#FFFFFF" />
            </g>
            {/* Destination pin */}
            <g>
              <path d="M112 6 C108 2 116 2 112 6 C108 2 116 2 112 6 Z" fill="#DC622F" />
              <circle cx="112" cy="22" r="6" fill="#DC622F" />
              <circle cx="112" cy="22" r="2.5" fill="#FFFFFF" />
            </g>
          </svg>
        </div>

        {/* Title + description */}
        <div className="space-y-1.5">
          <h3 className="text-[17px] font-extrabold leading-tight text-[#2A160C] dark:text-[#FFE8D6]">
            {t("dashboard.firstShipmentBanner.title")}
          </h3>
          <p className="text-[12px] leading-relaxed text-[#6B4A36] dark:text-[#D9C4B5] line-clamp-3">
            {t("dashboard.firstShipmentBanner.desc")}
          </p>
        </div>

        {/* 3-step mini guide */}
        <div className="flex items-center gap-1.5">
          {steps.map((s, i) => {
            const Icon = s.icon;
            return (
              <div
                key={i}
                className="flex flex-1 items-center gap-1.5 rounded-xl border border-[#DC622F]/15 bg-white/60 px-2 py-1.5 dark:bg-black/15"
              >
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-[#DC622F]/10 text-[#DC622F]">
                  <Icon className="h-3 w-3" />
                </span>
                <span className="text-[10px] font-semibold text-[#4A2E1F] dark:text-[#E8D5C5] leading-tight truncate">
                  {s.label}
                </span>
              </div>
            );
          })}
        </div>

        {/* CTA row */}
        <div className="flex items-center gap-2.5 pt-0.5">
          <button
            type="button"
            onClick={() => navigate("create-shipment")}
            className="masar-fsb-cta group inline-flex flex-1 items-center justify-center gap-1.5 rounded-xl bg-[#DC622F] px-4 py-2.5 text-[13px] font-bold text-white shadow-[0_6px_16px_-4px_rgba(220,98,47,0.55)] transition-all hover:bg-[#E8733D] active:scale-[0.99]"
          >
            <Plus className="h-4 w-4" />
            {t("dashboard.firstShipmentBanner.cta")}
            <ArrowLeft className="h-3.5 w-3.5 rtl-flip transition-transform group-hover:translate-x-[-2px] rtl:group-hover:translate-x-[2px]" />
          </button>
          <p
            className={cn(
              "hidden min-[400px]:block text-[10px] font-medium text-[#8A6450] dark:text-[#B89A85] leading-tight max-w-[5.5rem]"
            )}
          >
            {t("dashboard.firstShipmentBanner.hint")}
          </p>
        </div>
      </div>
    </section>
  );
}
