"use client";

import { useEffect, useMemo, useState } from "react";
import { Calculator, Loader2, ArrowLeftRight, Zap, ChevronLeft, X } from "lucide-react";
import { toast } from "sonner";
import { publicApi } from "@/lib/api/services";
import { usePublicData } from "@/hooks/useData";
import { ApiClientError } from "@/lib/api/client";
import { formatSAR, halToSar } from "@/lib/format";
import type { QuoteResponse, QuoteResult } from "@/types/api";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { useRouterStore } from "@/store/routerStore";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n";
import { ProfileRestrictionModal } from "@/components/common/ProfileRestrictionModal";
import { useIsProfileRestricted } from "@/components/common/ProfileRestrictionAlert";

export function QuickQuoteWidget() {
  const { cities, loading: citiesLoading } = usePublicData();
  const navigate = useRouterStore((s) => s.navigate);
  const { t, locale, isRTL } = useTranslation();
  const restricted = useIsProfileRestricted();
  const [restrictionOpen, setRestrictionOpen] = useState(false);
  const [originCityId, setOriginCityId] = useState("");
  const [destCityId, setDestCityId] = useState("");
  const [weightKg, setWeightKg] = useState("1");
  const [quotes, setQuotes] = useState<QuoteResult[]>([]);
  const [busy, setBusy] = useState(false);
  // Mobile: the quote experience opens in a CUSTOM bottom-sheet (NOT a Radix
  // Dialog — Radix's transform animation glitches on the side on RTL mobile).
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (cities.length === 0) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOriginCityId((current) => current || cities[0].id);
    setDestCityId((current) => current || cities[Math.min(1, cities.length - 1)].id);
  }, [cities]);

  // Lock body scroll while the bottom-sheet is open so the page behind stays
  // fixed — matches native mobile sheet behavior.
  useEffect(() => {
    if (!mobileOpen) return;
    const original = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = original;
    };
  }, [mobileOpen]);

  const cityById = useMemo(
    () =>
      new Map(
        cities.map((city) => [
          city.id,
          locale === "en"
            ? city.nameEn || city.nameAr || city.id
            : city.nameAr || city.nameEn || city.id,
        ])
      ),
    [cities, locale]
  );

  const calculate = async () => {
    const weight = Number(weightKg);
    if (!originCityId || !destCityId) {
      toast.error(t("dashboard.quoteWidget.selectOriginAndDestFirst"));
      return;
    }
    if (!Number.isFinite(weight) || weight <= 0 || weight > 1000) {
      toast.error(t("dashboard.quoteWidget.enterValidWeight"));
      return;
    }

    setBusy(true);
    setQuotes([]);
    try {
      const response = await publicApi.quote({
        originCityId,
        destCityId,
        paymentMode: "PREPAID",
        packages: [
          {
            weightGrams: Math.round(weight * 1000),
            description: t("dashboard.quoteWidget.parcelDefaultDesc"),
            quantity: 1,
          },
        ],
      } as Parameters<typeof publicApi.quote>[0]);
      const list = Array.isArray(response)
        ? response
        : ((response as QuoteResponse).quotes ??
            ((response as QuoteResponse).best ? [(response as QuoteResponse).best as QuoteResult] : []));
      // Prices come straight from the backend pricing engine — no client-side
      // adjustments, so what the user sees here is exactly what the shipment
      // wizard will quote again server-side.
      const validQuotes = list.filter((quote) => typeof quote.totalHal === "number");
      setQuotes(validQuotes);
      if (validQuotes.length === 0) {
        toast.info(t("dashboard.quoteWidget.noQuotesAvailable"));
      }
    } catch (error) {
      toast.error(
        error instanceof ApiClientError ? error.message : t("dashboard.quoteWidget.fetchQuotesFailed")
      );
    } finally {
      setBusy(false);
    }
  };

  const bestPrice = quotes.reduce<number | null>(
    (best, quote) =>
      best === null || Number(quote.totalHal) < best
        ? Number(quote.totalHal)
        : best,
    null
  );

  /** Pre-fill CreateShipmentPage via the router store params. */
  const handleShipWithThis = (quote: QuoteResult) => {
    // Restricted users can't create shipments yet — surface the verification
    // modal instead of routing to a page that would just block them.
    if (restricted) {
      setRestrictionOpen(true);
      return;
    }
    const carrierDisplayName =
      locale === "en"
        ? quote.carrierNameEn ?? quote.carrierName ?? quote.carrierNameAr ?? t("dashboard.quoteWidget.carrierFallback")
        : quote.carrierNameAr ?? quote.carrierName ?? t("dashboard.quoteWidget.carrierFallback");
    navigate("create-shipment", {
      originCityId: String(originCityId),
      destCityId: String(destCityId),
      weightKg: String(weightKg),
      carrierCode: quote.carrierCode ?? "",
      carrierNameAr: quote.carrierNameAr ?? "",
      serviceType: quote.serviceCode ?? quote.serviceType ?? "",
      totalHal: String(quote.totalHal ?? 0),
    });
    toast.success(t("dashboard.quoteWidget.preparingShipmentToast", { carrier: carrierDisplayName }));
  };

  // ---- Shared quote form (used by both desktop card and mobile sheet) ----
  const renderQuoteForm = () => (
    <div className="space-y-3 sm:space-y-4">
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-2 sm:gap-3">
        <div className="min-w-0 space-y-1">
          <Label>{t("dashboard.quoteWidget.originCity")}</Label>
          <Select value={originCityId} onValueChange={setOriginCityId}>
            <SelectTrigger className="h-9 text-xs" disabled={citiesLoading || cities.length === 0}>
              <SelectValue placeholder={t("dashboard.quoteWidget.selectOriginCity")} />
            </SelectTrigger>
            <SelectContent>
              {cities.map((city) => (
                <SelectItem key={city.id} value={city.id}>
                  {locale === "en"
                    ? city.nameEn || city.nameAr || city.id
                    : city.nameAr || city.nameEn || city.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1">
          <Label>{t("dashboard.quoteWidget.destCity")}</Label>
          <Select value={destCityId} onValueChange={setDestCityId}>
            <SelectTrigger className="h-9 text-xs" disabled={citiesLoading || cities.length === 0}>
              <SelectValue placeholder={t("dashboard.quoteWidget.selectDestCity")} />
            </SelectTrigger>
            <SelectContent>
              {cities.map((city) => (
                <SelectItem key={city.id} value={city.id}>
                  {locale === "en"
                    ? city.nameEn || city.nameAr || city.id
                    : city.nameAr || city.nameEn || city.id}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <div className="min-w-0 space-y-1">
          <Label>{t("dashboard.quoteWidget.estimatedWeightKg")}</Label>
          <Input
            className="h-9 text-sm"
            type="number"
            min="0.1"
            max="1000"
            step="0.1"
            value={weightKg}
            onChange={(event) => setWeightKg(event.target.value)}
            dir="ltr"
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="text-xs text-muted-foreground flex items-center gap-2">
          <ArrowLeftRight className="h-3.5 w-3.5" />
          {cityById.get(originCityId) ?? t("common.none")} {locale === "en" ? "→" : "←"} {cityById.get(destCityId) ?? t("common.none")}
        </div>
        <Button type="button" onClick={calculate} disabled={busy || citiesLoading} className="gap-2">
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
          {t("dashboard.quoteWidget.comparePrices")}
        </Button>
      </div>

      {quotes.length > 0 && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 border-t border-border pt-4">
          {quotes
            .slice()
            .sort((a, b) => Number(a.totalHal) - Number(b.totalHal))
            .map((quote, index) => (
              <div
                key={`${quote.carrierCode ?? quote.carrierId ?? index}-${quote.serviceCode ?? "service"}`}
                className={cn(
                  "rounded-xl border p-3 flex flex-col gap-2",
                  quote.totalHal === bestPrice
                    ? "border-emerald-300 bg-emerald-50/40 dark:border-emerald-500/40 dark:bg-emerald-500/10"
                    : "border-border"
                )}
              >
                <div className="flex items-start justify-between gap-2">
                  <p className="text-sm font-semibold">
                    {locale === "en"
                      ? quote.carrierNameEn ?? quote.carrierName ?? quote.carrierNameAr ?? t("dashboard.quoteWidget.carrierFallback")
                      : quote.carrierNameAr ?? quote.carrierName ?? t("dashboard.quoteWidget.carrierFallback")}
                  </p>
                  {quote.totalHal === bestPrice && (
                    <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-bold text-emerald-700 dark:bg-emerald-500/20 dark:text-emerald-300">
                      {t("dashboard.quoteWidget.lowestPrice")}
                    </span>
                  )}
                </div>
                <p className="text-xl font-bold text-primary" dir="ltr">
                  {formatSAR(halToSar(Number(quote.totalHal)), { withSymbol: false })} {t("common.sar")}
                </p>
                <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                  <span>{quote.serviceCode ?? quote.serviceType ?? t("dashboard.quoteWidget.standardService")}</span>
                  <span>{quote.etaTextAr ?? t("dashboard.quoteWidget.etaUnspecified")}</span>
                </div>
                {/* "Ship with this offer" button — passes data to CreateShipmentPage */}
                <Button
                  type="button"
                  size="sm"
                  onClick={() => handleShipWithThis(quote)}
                  className="gap-1.5 mt-1 w-full bg-[#C5D86D] text-[#0F352E] hover:bg-[#d3e47e] font-bold"
                >
                  <Zap className="h-3.5 w-3.5" />
                  {t("dashboard.quoteWidget.shipWithThisOffer")}
                </Button>
              </div>
            ))}
        </div>
      )}
      <p className="text-[11px] text-muted-foreground">
        {t("dashboard.quoteWidget.disclaimer")}
      </p>
    </div>
  );

  return (
    <>
      <ProfileRestrictionModal open={restrictionOpen} onOpenChange={setRestrictionOpen} />

      {/* ===== DESKTOP: original full card (unchanged) ===== */}
      <Card className="hidden lg:block">
        <CardHeader className="px-3 pt-3 pb-2 sm:px-6 sm:pt-6 sm:pb-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <Calculator className="h-4 w-4 text-primary" />
            {t("dashboard.quoteWidget.title")}
          </CardTitle>
          <p className="text-xs text-muted-foreground">
            {t("dashboard.quoteWidget.subtitle")}
          </p>
        </CardHeader>
        <CardContent className="px-3 pb-3 pt-0 sm:p-6">
          {renderQuoteForm()}
        </CardContent>
      </Card>

      {/* ===== MOBILE: a single tappable button that opens a CUSTOM bottom-sheet
            (no Radix Dialog — its transform causes a side glitch on RTL).
            The sheet slides up from the bottom with a drag-handle and a dark
            scrim, exactly like a native mobile sheet. ===== */}
      <button
        type="button"
        onClick={() => setMobileOpen(true)}
        className="masar-quote-trigger lg:hidden group flex w-full items-center gap-3 rounded-2xl border border-border bg-card p-3.5 text-start transition-all hover:border-primary/30 hover:shadow-card-hover active:scale-[0.99]"
      >
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-primary/10 text-primary transition-transform group-hover:scale-105">
          <Calculator className="h-5 w-5" />
        </div>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-bold text-foreground">
            {t("dashboard.more.quoteButton.title")}
          </p>
          <p className="text-[11px] text-muted-foreground truncate mt-0.5">
            {t("dashboard.more.quoteButton.desc")}
          </p>
        </div>
        <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-primary px-3.5 py-1.5 text-xs font-bold text-primary-foreground shadow-sm">
          {t("dashboard.more.quoteButton.cta")}
          <ChevronLeft className={cn("h-3.5 w-3.5", isRTL ? "" : "rotate-180")} />
        </span>
      </button>

      {/* ===== CUSTOM BOTTOM-SHEET (mobile only) ===== */}
      {mobileOpen && (
        <div
          className="masar-sheet-root lg:hidden fixed inset-0 z-[60] flex items-end"
          role="dialog"
          aria-modal="true"
          aria-label={t("dashboard.quoteWidget.title")}
        >
          {/* Dark scrim (fade-in) */}
          <button
            type="button"
            aria-label={t("common.close")}
            onClick={() => setMobileOpen(false)}
            className="masar-sheet-scrim absolute inset-0 bg-black/50 backdrop-blur-[2px]"
          />
          {/* Sheet panel (slides up from the bottom) */}
          <div className="masar-sheet-panel relative w-full max-h-[88dvh] flex flex-col rounded-t-[1.75rem] border-t border-border bg-card shadow-[0_-12px_40px_-8px_rgba(0,0,0,0.25)]">
            {/* Drag handle + header */}
            <div className="shrink-0 px-4 pt-3 pb-2.5 border-b border-border">
              <div className="mx-auto mb-2.5 h-1.5 w-10 rounded-full bg-muted-foreground/30" />
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5">
                  <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-primary/10 text-primary">
                    <Calculator className="h-4 w-4" />
                  </div>
                  <div>
                    <p className="text-base font-bold text-foreground leading-tight">
                      {t("dashboard.quoteWidget.title")}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      {t("dashboard.quoteWidget.subtitle")}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setMobileOpen(false)}
                  aria-label={t("common.close")}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-border bg-muted/40 text-muted-foreground hover:bg-muted transition-colors"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            {/* Scrollable form body */}
            <div className="flex-1 overflow-y-auto overscroll-contain px-4 py-4">
              {renderQuoteForm()}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
