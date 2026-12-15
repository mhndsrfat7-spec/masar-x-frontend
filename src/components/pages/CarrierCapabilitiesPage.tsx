"use client";

import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, PackageCheck, RefreshCw, Settings2, ShieldCheck, Truck, X } from "lucide-react";
import { PageHeader } from "@/components/common/PageHeader";
import { LoadingState, ErrorState, EmptyState } from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { usePublicData } from "@/hooks/useData";
import { carrierCapabilitiesApi, isDemoMode } from "@/lib/api/services";
import { useRouterStore } from "@/store/routerStore";
import { ApiClientError } from "@/lib/api/client";
import { useTranslation } from "@/i18n";
import type { Carrier, CarrierCapabilityResponse } from "@/types/api";

export function CarrierCapabilitiesPage() {
  const navigate = useRouterStore((s) => s.navigate);
  const { carriers, loading, reload } = usePublicData();
  const { t, dict, locale, dir } = useTranslation();
  const [selectedCode, setSelectedCode] = useState<string | null>(null);
  // Whether the details sheet/modal is open. Selection still flows through
  // `selectedCode` exactly as before (same state, same fetch effect) — only
  // the presentation changed from a side panel to a sheet/modal.
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [detailsState, setDetailsState] = useState<{
    code: string;
    status: "ready" | "error";
    data?: CarrierCapabilityResponse;
    error?: string;
  } | null>(null);
  // Bumped to force the capabilities-fetch effect to re-run (retry/refresh).
  const [retryToken, setRetryToken] = useState(0);

  const details = detailsState?.code === selectedCode ? detailsState.data ?? null : null;
  const detailsError = detailsState?.code === selectedCode ? detailsState.error ?? null : null;
  const detailsLoading = Boolean(selectedCode && detailsState?.code !== selectedCode);

  const selectedCarrier = useMemo(() => carriers.find((carrier) => carrier.code === selectedCode) ?? null, [carriers, selectedCode]);

  // Existing capabilities fetch — UNCHANGED. No new queries, same endpoint,
  // same caching keyed by code. Fires when a carrier is selected.
  useEffect(() => {
    if (!selectedCode) return;
    let active = true;
    carrierCapabilitiesApi.get(selectedCode)
      .then((response) => {
        if (active) setDetailsState({ code: selectedCode, status: "ready", data: response });
      })
      .catch((error) => {
        if (!active) return;
        setDetailsState({
          code: selectedCode,
          status: "error",
          error: error instanceof ApiClientError ? error.message : t("carriersPage.fetchCapabilitiesFailed"),
        });
      });
    return () => { active = false; };
  }, [selectedCode, t, retryToken]);

  // Lock body scroll while the details sheet/modal is open (native feel).
  useEffect(() => {
    if (!detailsOpen) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [detailsOpen]);

  /**
   * CUSTOMER-FACING CARRIER NAME — uses `nameAr` / `nameEn` ONLY.
   * Internal `apiMode` and `code` (e.g. MW_SMSA) are never rendered, so the
   * intermediary/agent layer is never exposed to the customer frontend.
   */
  const capabilityLabels = dict.carriersPage.capabilities as Record<string, string>;

  const carrierDisplayName = (carrier: Carrier) =>
    locale === "en" ? carrier.nameEn || carrier.nameAr : carrier.nameAr || carrier.nameEn;

  const openCarrier = (code: string) => {
    setSelectedCode(code);
    setDetailsOpen(true);
  };

  // Shared details body — rendered inside both the mobile sheet and the
  // desktop modal. Header (logo + name) lives in the sheet/modal chrome, so
  // this body starts at the capabilities.
  const renderDetailsBody = () => {
    if (!selectedCarrier) {
      return <EmptyState title={t("carriersPage.selectCarrierTitle")} description={t("carriersPage.selectCarrierDesc")} icon={PackageCheck} />;
    }
    if (detailsLoading) {
      return <LoadingState message={t("carriersPage.loadingSpecs")} />;
    }
    if (detailsError) {
      return <ErrorState message={`${detailsError}. ${t("carriersPage.backendEndpointNote")}`} onRetry={() => { setDetailsState(null); setRetryToken((v) => v + 1); }} />;
    }
    if (!details) return null;

    return (
      <div className="space-y-4">
        {/* Capabilities badges */}
        <Card>
          <CardContent className="space-y-3 p-4">
            <h3 className="text-sm font-semibold flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-primary" />
              {t("carriersPage.availableServicesTitle")}
            </h3>
            <div className="flex flex-wrap gap-2">
              {(details.capabilities ?? []).map((capability) => (
                <Badge key={capability} variant="outline" className="gap-1.5">
                  <CheckCircle2 className="h-3 w-3 text-emerald-600" />
                  {capabilityLabels[capability] ?? capability}
                </Badge>
              ))}
              {details.capabilities.length === 0 && (
                <p className="text-xs text-muted-foreground">{t("carriersPage.noCapabilitiesSent")}</p>
              )}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <Metric label={t("carriersPage.codLabel")} value={details.carrier.codSupported ? t("carriersPage.supported") : t("carriersPage.notSupported")} icon={<ShieldCheck className="h-4 w-4" />} />
              <Metric label={t("carriersPage.definedServicesLabel")} value={String(details.services?.length ?? 0)} icon={<Settings2 className="h-4 w-4" />} />
            </div>
          </CardContent>
        </Card>

        {/* Services list */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-primary" />
              {t("carriersPage.availableServicesTitle")}
            </CardTitle>
          </CardHeader>
          <CardContent>
            {details.services?.length ? (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {details.services.map((service) => (
                  <div key={service.code ?? service.name} className="rounded-lg border border-border p-3">
                    <p className="text-sm font-medium">
                      {locale === "en" ? service.name ?? service.nameAr ?? service.code : service.nameAr ?? service.name ?? service.code}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {service.domestic ? t("carriersPage.domestic") : ""}
                      {service.domestic && service.international ? " · " : ""}
                      {service.international ? t("carriersPage.international") : ""}
                    </p>
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-xs text-muted-foreground">{t("carriersPage.noPublishedServices")}</p>
            )}
          </CardContent>
        </Card>

        {/* Custom / dynamic fields */}
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm flex items-center gap-2">
              <Settings2 className="h-4 w-4 text-primary" />
              {t("carriersPage.dynamicFieldsTitle")}
            </CardTitle>
            <p className="text-xs text-muted-foreground">{t("carriersPage.dynamicFieldsSubtitle")}</p>
          </CardHeader>
          <CardContent className="space-y-2">
            {details.customFields?.length ? (
              details.customFields.map((field) => (
                <div key={field.key} className="rounded-lg border border-border p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-medium">{locale === "en" ? field.labelEn || field.labelAr : field.labelAr}</p>
                    <div className="flex gap-2">
                      <Badge variant="outline">{field.type}</Badge>
                      <Badge variant={field.required ? "destructive" : "secondary"}>
                        {field.required ? t("common.required") : t("common.optional")}
                      </Badge>
                    </div>
                  </div>
                  <p className="mt-1 text-[11px] text-muted-foreground" dir="ltr">{field.key}</p>
                  {field.helpTextAr && <p className="mt-1 text-xs text-muted-foreground">{field.helpTextAr}</p>}
                </div>
              ))
            ) : (
              <EmptyState title={t("carriersPage.noCustomFieldsTitle")} description={t("carriersPage.noCustomFieldsDesc")} icon={CheckCircle2} />
            )}
          </CardContent>
        </Card>

        {/* Create shipment with this carrier — selection/navigation UNCHANGED */}
        <Button className="w-full gap-2" onClick={() => { setDetailsOpen(false); navigate("create-shipment"); }}>
          <PackageCheck className="h-4 w-4" />
          {t("carriersPage.createShipmentWithCarrierBtn")}
        </Button>
      </div>
    );
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("carriersPage.title")}
        description={t("carriersPage.description")}
        action={
          <Button variant="outline" onClick={() => { reload(); setDetailsState(null); setRetryToken((v) => v + 1); }} className="gap-2">
            <RefreshCw className="h-4 w-4" />
            {t("carriersPage.refreshCarriersBtn")}
          </Button>
        }
      />

      {isDemoMode() && (
        <div className="rounded-lg border border-amber-500/20 bg-amber-500/5 px-3 py-2 text-xs text-amber-700">
          {t("carriersPage.demoNotice")}
        </div>
      )}

      {/* ===== CARRIER CARDS GRID — logo + company name only ===== */}
      {loading ? (
        <LoadingState message={t("carriersPage.loadingCarriers")} />
      ) : carriers.length === 0 ? (
        <EmptyState title={t("carriersPage.noActiveCarriersTitle")} description={t("carriersPage.noActiveCarriersDesc")} icon={Truck} />
      ) : (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 sm:gap-4">
          {carriers.map((carrier) => (
            <button
              key={carrier.id}
              type="button"
              onClick={() => openCarrier(carrier.code)}
              className="group flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-4 text-center transition-all hover:border-primary/40 hover:shadow-card-hover hover:-translate-y-0.5 active:scale-[0.99] min-w-0"
              aria-label={carrierDisplayName(carrier)}
            >
              <CarrierLogo carrier={carrier} size="card" locale={locale} />
              <span className="line-clamp-2 min-w-0 w-full text-sm font-semibold text-foreground break-words">
                {carrierDisplayName(carrier)}
              </span>
            </button>
          ))}
        </div>
      )}

      {/* ===== DETAILS: mobile bottom-sheet / desktop centered modal =====
          A single custom overlay+panel (no Radix Dialog — avoids the RTL
          mobile transform glitch). Mobile: anchored to bottom, slides up.
          Desktop (lg): centered, max-w-2xl, rounded card. */}
      {detailsOpen && (
        <div
          dir={dir}
          className="masar-sheet-root fixed inset-0 z-[60] flex items-end lg:items-center lg:justify-center"
          role="dialog"
          aria-modal="true"
          aria-label={selectedCarrier ? carrierDisplayName(selectedCarrier) : t("carriersPage.title")}
        >
          {/* Dark scrim (fade-in) */}
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => setDetailsOpen(false)}
            className="masar-sheet-scrim absolute inset-0 bg-black/50 backdrop-blur-[2px]"
          />
          {/* Panel: bottom-sheet on mobile, centered modal on desktop */}
          <div className="masar-sheet-panel relative w-full lg:max-w-2xl max-h-[88dvh] lg:max-h-[85dvh] flex flex-col rounded-t-[1.75rem] lg:rounded-2xl border-t lg:border border-border bg-card shadow-[0_-12px_40px_-8px_rgba(0,0,0,0.25)] lg:shadow-xl">
            {/* Header: drag handle (mobile) + logo + name + close */}
            <div className="shrink-0 px-4 lg:px-6 pt-3 pb-2.5 border-b border-border">
              <div className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-muted-foreground/30 lg:hidden" />
              <div className="flex items-center justify-between gap-2 min-w-0">
                <div className="flex items-center gap-2.5 min-w-0">
                  {selectedCarrier && <CarrierLogo carrier={selectedCarrier} size="md" locale={locale} />}
                  <div className="min-w-0">
                    <p className="truncate text-base font-bold text-foreground leading-tight">
                      {selectedCarrier ? carrierDisplayName(selectedCarrier) : ""}
                    </p>
                    {selectedCarrier && (
                      <p className="truncate text-[11px] text-muted-foreground mt-0.5">
                        {t("carriersPage.definedServicesLabel")}: {selectedCarrier.services?.length ?? 0}
                      </p>
                    )}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setDetailsOpen(false)}
                  aria-label={t("common.close")}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground hover:bg-muted transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {/* Scrollable details body */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 lg:px-6 py-4">
              {renderDetailsBody()}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, icon }: { label: string; value: string; icon: React.ReactNode }) {
  return (
    <div className="flex items-center gap-3 rounded-xl border border-border p-3">
      <div className="rounded-lg bg-primary/10 p-2 text-primary">{icon}</div>
      <div className="min-w-0">
        <p className="text-[11px] text-muted-foreground">{label}</p>
        <p className="mt-0.5 text-sm font-semibold truncate">{value}</p>
      </div>
    </div>
  );
}

/**
 * Carrier logo tile — shows the carrier's official logo when available
 * (`logoUrl`), otherwise a clean monogram tile. NEVER exposes apiMode or
 * internal codes. `object-contain` preserves the logo aspect ratio without
 * stretching; no extra network requests are made (logoUrl comes with the list).
 */
function CarrierLogo({ carrier, size = "md", locale }: { carrier: Carrier; size?: "md" | "lg" | "card"; locale: "ar" | "en" }) {
  const initial = (locale === "en" ? carrier.nameEn || carrier.nameAr : carrier.nameAr || carrier.nameEn || "؟").trim().charAt(0);
  const dim =
    size === "card" ? "h-16 w-16 text-2xl"
    : size === "lg" ? "h-14 w-14 text-xl"
    : "h-11 w-11 text-base";
  if (carrier.logoUrl) {
    return (
      <img
        src={carrier.logoUrl}
        alt={carrier.nameAr}
        className={`${dim} rounded-xl object-contain border border-border bg-white p-1.5`}
        loading="lazy"
      />
    );
  }
  return (
    <div className={`${dim} grid place-items-center rounded-xl bg-primary/10 font-bold text-primary`} aria-hidden>
      {initial}
    </div>
  );
}
