"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Truck,
  Calculator,
  PackageSearch,
  ShieldCheck,
  Wallet,
  BarChart3,
  ArrowLeft,
  MapPin,
  Search,
  Loader2,
  Check,
  Phone,
  Mail,
  Zap,
} from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { LanguageSwitcher } from "@/components/common/LanguageSwitcher";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Card, CardContent } from "@/components/ui/card";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { useRouterStore } from "@/store/routerStore";
import { publicApi } from "@/lib/api/services";
import { usePublicData } from "@/hooks/useData";
import { ApiClientError } from "@/lib/api/client";
import { formatSAR, halToSar } from "@/lib/format";
import type { QuoteResult } from "@/types/api";
import { useTranslation } from "@/i18n";

/**
 * Public landing page (desktop / wide-viewport web).
 *
 * Shown to unauthenticated visitors on desktop instead of dropping them
 * straight on the login card. Combines a branded hero, an instant price
 * calculator wired to /public/quote, live shipment tracking via
 * /public/track, the platform's value props, the carrier partners, and a
 * full footer. Every CTA funnels toward register/login.
 */
export function LandingPage() {
  const { t } = useTranslation();
  const navigate = useRouterStore((s) => s.navigate);

  return (
    <div className="flex min-h-screen flex-col bg-background text-foreground">
      <LandingNavbar onLogin={() => navigate("login")} onRegister={() => navigate("register")} />
      <LandingHero onRegister={() => navigate("register")} />
      <LandingQuoteSection />
      <LandingTrackSection />
      <LandingFeatures />
      <LandingPartners />
      <LandingFooter />
    </div>
  );
}

/* ---------------------------------------------------------------- Navbar */

function LandingNavbar({ onLogin, onRegister }: { onLogin: () => void; onRegister: () => void }) {
  const { t } = useTranslation();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  const links = [
    { href: "#about", label: t("landing.navAbout") },
    { href: "#quote", label: t("landing.navQuote") },
    { href: "#track", label: t("landing.navTrack") },
    { href: "#features", label: t("landing.navFeatures") },
    { href: "#partners", label: t("landing.navPartners") },
  ];

  return (
    <header
      className={`sticky top-0 z-30 w-full border-b transition-colors ${
        scrolled ? "border-border bg-background/95 backdrop-blur" : "border-transparent bg-background"
      }`}
    >
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-4 sm:px-6 lg:px-8">
        <Logo size={40} />
        <nav className="hidden items-center gap-1 lg:flex">
          {links.map((l) => (
            <a
              key={l.href}
              href={l.href}
              className="rounded-lg px-3 py-2 text-sm font-medium text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              {l.label}
            </a>
          ))}
        </nav>
        <div className="flex items-center gap-2">
          <LanguageSwitcher variant="topbar" />
          <ThemeToggle />
          <Button variant="ghost" size="sm" className="hidden sm:inline-flex" onClick={onLogin}>
            {t("landing.login")}
          </Button>
          <Button size="sm" onClick={onRegister} className="gap-1.5">
            {t("landing.createAccount")}
          </Button>
        </div>
      </div>
    </header>
  );
}

/* ------------------------------------------------------------------ Hero */

function LandingHero({ onRegister }: { onRegister: () => void }) {
  const { t } = useTranslation();

  return (
    <section id="about" className="relative overflow-hidden">
      <div className="absolute inset-0 bg-gradient-to-bl from-[#DC622F] via-[#DC622F] to-[#B94A20]" />
      <div className="pointer-events-none absolute -top-32 -end-24 h-96 w-96 rounded-full bg-white/10 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -start-24 h-96 w-96 rounded-full bg-emerald-300/10 blur-3xl" />

      <div className="relative mx-auto grid max-w-7xl items-center gap-10 px-4 py-20 sm:px-6 lg:grid-cols-2 lg:py-28 lg:px-8">
        <div className="flex flex-col items-start gap-6 text-white">
          <Badge className="bg-white/15 text-white hover:bg-white/20">
            <Zap className="h-3.5 w-3.5" />
            {t("landing.heroBadge")}
          </Badge>
          <h1 className="text-4xl font-extrabold leading-tight tracking-tight sm:text-5xl">
            {t("landing.heroTitle")}
          </h1>
          <p className="max-w-xl text-base leading-relaxed text-white/90 sm:text-lg">
            {t("landing.heroSubtitle")}
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              size="lg"
              className="gap-2 bg-white text-[#DC622F] hover:bg-white/90"
              onClick={onRegister}
            >
              {t("landing.heroStartCta")}
              <ArrowLeft className="h-4 w-4 rtl-flip" />
            </Button>
            <a
              href="#quote"
              className="inline-flex h-12 items-center gap-2 rounded-xl border border-white/30 px-6 text-sm font-semibold text-white hover:bg-white/10"
            >
              <Calculator className="h-4 w-4" />
              {t("landing.heroQuoteCta")}
            </a>
          </div>
          <div className="flex flex-wrap items-center gap-x-6 gap-y-2 pt-2 text-sm text-white/85">
            <span className="flex items-center gap-1.5">
              <Check className="h-4 w-4" /> {t("landing.heroPoint1")}
            </span>
            <span className="flex items-center gap-1.5">
              <Check className="h-4 w-4" /> {t("landing.heroPoint2")}
            </span>
            <span className="flex items-center gap-1.5">
              <Check className="h-4 w-4" /> {t("landing.heroPoint3")}
            </span>
          </div>
        </div>

        {/* Visual cluster */}
        <div className="relative hidden lg:block">
          <div className="grid grid-cols-2 gap-4">
            <StatTile icon={<Truck className="h-6 w-6" />} value="51" label={t("landing.statCities")} />
            <StatTile icon={<PackageSearch className="h-6 w-6" />} value="3" label={t("landing.statCarriers")} />
            <StatTile icon={<Wallet className="h-6 w-6" />} value="15%" label={t("landing.statVat")} />
            <StatTile icon={<ShieldCheck className="h-6 w-6" />} value="OTP" label={t("landing.statSecure")} />
          </div>
        </div>
      </div>
    </section>
  );
}

function StatTile({ icon, value, label }: { icon: React.ReactNode; value: string; label: string }) {
  return (
    <div className="rounded-2xl border border-white/15 bg-white/10 p-5 text-white backdrop-blur-sm">
      <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-white/15">{icon}</div>
      <div className="text-2xl font-extrabold">{value}</div>
      <div className="text-xs text-white/80">{label}</div>
    </div>
  );
}

/* ---------------------------------------------------- Instant quote */

function LandingQuoteSection() {
  const { t } = useTranslation();
  const navigate = useRouterStore((s) => s.navigate);
  const { cities } = usePublicData();

  const [originCityId, setOriginCityId] = useState("");
  const [destCityId, setDestCityId] = useState("");
  const [weightKg, setWeightKg] = useState("1");
  const [quotes, setQuotes] = useState<QuoteResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const canQuote = useMemo(
    () => Boolean(originCityId && destCityId && originCityId !== destCityId),
    [originCityId, destCityId]
  );

  const handleQuote = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canQuote) return;
    setBusy(true);
    setError(null);
    setQuotes([]);
    try {
      const weightGrams = Math.max(100, Math.round(Number(weightKg || 1) * 1000));
      const res = await publicApi.quote({
        originCityId,
        destCityId,
        paymentMode: "PREPAID",
        packages: [{ weightGrams, description: "طرد عام", quantity: 1 }],
      } as any);
      const list = Array.isArray(res) ? res : (res as any)?.quotes ?? [];
      setQuotes(list);
      if (!list.length) setError(t("landing.quoteNoResults"));
    } catch (err) {
      setError(
        err instanceof ApiClientError ? err.message : t("landing.quoteFailed")
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="quote" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto mb-10 max-w-2xl text-center">
        <h2 className="text-3xl font-extrabold tracking-tight">{t("landing.quoteTitle")}</h2>
        <p className="mt-2 text-muted-foreground">{t("landing.quoteSubtitle")}</p>
      </div>

      <Card className="mx-auto max-w-3xl">
        <CardContent className="p-6">
          <form onSubmit={handleQuote} className="grid gap-4 sm:grid-cols-2">
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-primary" /> {t("landing.originCity")}
              </Label>
              <Select value={originCityId} onValueChange={setOriginCityId}>
                <SelectTrigger><SelectValue placeholder={t("landing.selectCity")} /></SelectTrigger>
                <SelectContent>
                  {cities.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.nameAr}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <MapPin className="h-4 w-4 text-primary" /> {t("landing.destCity")}
              </Label>
              <Select value={destCityId} onValueChange={setDestCityId}>
                <SelectTrigger><SelectValue placeholder={t("landing.selectCity")} /></SelectTrigger>
                <SelectContent>
                  {cities.map((c) => (
                    <SelectItem key={c.id} value={c.id}>{c.nameAr}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2 sm:col-span-2">
              <Label>{t("landing.weightKg")}</Label>
              <Input
                type="number"
                min={0.1}
                step={0.1}
                value={weightKg}
                onChange={(e) => setWeightKg(e.target.value)}
                dir="ltr"
              />
            </div>
            <div className="sm:col-span-2">
              <Button type="submit" size="lg" className="w-full gap-2" disabled={busy || !canQuote}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Calculator className="h-4 w-4" />}
                {t("landing.calcQuote")}
              </Button>
            </div>
          </form>

          {error && (
            <p className="mt-4 rounded-lg bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>
          )}

          {quotes.length > 0 && (
            <div className="mt-6 space-y-2">
              {quotes.map((q, i) => {
                const sar = halToSar(q.totalHal ?? q.priceHal ?? (q as any).price ?? 0);
                return (
                  <div
                    key={q.carrierCode ?? i}
                    className="flex items-center justify-between rounded-xl border border-border bg-muted/30 px-4 py-3"
                  >
                    <div className="flex items-center gap-3">
                      <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-primary/10 text-primary">
                        <Truck className="h-4 w-4" />
                      </div>
                      <div>
                        <p className="text-sm font-semibold">{q.carrierNameAr ?? q.carrierCode}</p>
                        <p className="text-xs text-muted-foreground">
                          {String(q.deliveryDaysMin ?? "—")}–{String(q.deliveryDaysMax ?? "—")} {t("landing.days")}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-base font-extrabold text-primary">{formatSAR(sar)}</span>
                      <Button size="sm" className="gap-1.5" onClick={() => navigate("register")}>
                        {t("landing.shipWithThis")}
                        <ArrowLeft className="h-3.5 w-3.5 rtl-flip" />
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

/* --------------------------------------------------------- Live track */

function LandingTrackSection() {
  const { t } = useTranslation();
  const [trackingNumber, setTrackingNumber] = useState("");
  const [result, setResult] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleTrack = async (e: React.FormEvent) => {
    e.preventDefault();
    const num = trackingNumber.trim();
    if (!num) return;
    setBusy(true);
    setError(null);
    setResult(null);
    try {
      const res = await publicApi.track(num);
      setResult(res);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : t("landing.trackFailed"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section id="track" className="bg-muted/30 py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <h2 className="text-3xl font-extrabold tracking-tight">{t("landing.trackTitle")}</h2>
          <p className="mt-2 text-muted-foreground">{t("landing.trackSubtitle")}</p>
        </div>
        <Card className="mx-auto max-w-2xl">
          <CardContent className="p-6">
            <form onSubmit={handleTrack} className="flex flex-col gap-3 sm:flex-row">
              <div className="relative flex-1">
                <Search className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
                <Input
                  value={trackingNumber}
                  onChange={(e) => setTrackingNumber(e.target.value)}
                  placeholder={t("landing.trackPlaceholder")}
                  className="ps-9"
                  dir="ltr"
                />
              </div>
              <Button type="submit" size="lg" className="gap-2" disabled={busy}>
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <PackageSearch className="h-4 w-4" />}
                {t("landing.trackBtn")}
              </Button>
            </form>
            {error && (
              <p className="mt-4 rounded-lg bg-destructive/5 px-3 py-2 text-sm text-destructive">{error}</p>
            )}
            {result && (
              <div className="mt-4 rounded-xl border border-border bg-background p-4">
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold">{result.trackingNumber ?? trackingNumber}</span>
                  {result.statusAr && (
                    <Badge variant="outline" className="bg-primary/5 text-primary border-primary/20">
                      {result.statusAr}
                    </Badge>
                  )}
                </div>
                {Array.isArray(result.events) && result.events.length > 0 && (
                  <ol className="mt-3 space-y-2">
                    {result.events.slice(0, 4).map((ev: any, i: number) => (
                      <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                        <span className="mt-1 h-1.5 w-1.5 shrink-0 rounded-full bg-primary" />
                        <span>{ev.descriptionAr ?? ev.description ?? ev.status}</span>
                      </li>
                    ))}
                  </ol>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- Features */

function LandingFeatures() {
  const { t } = useTranslation();
  const items = [
    { icon: <Truck className="h-6 w-6" />, title: t("landing.feat1Title"), desc: t("landing.feat1Desc") },
    { icon: <Calculator className="h-6 w-6" />, title: t("landing.feat2Title"), desc: t("landing.feat2Desc") },
    { icon: <Wallet className="h-6 w-6" />, title: t("landing.feat3Title"), desc: t("landing.feat3Desc") },
    { icon: <BarChart3 className="h-6 w-6" />, title: t("landing.feat4Title"), desc: t("landing.feat4Desc") },
    { icon: <ShieldCheck className="h-6 w-6" />, title: t("landing.feat5Title"), desc: t("landing.feat5Desc") },
    { icon: <PackageSearch className="h-6 w-6" />, title: t("landing.feat6Title"), desc: t("landing.feat6Desc") },
  ];
  return (
    <section id="features" className="mx-auto max-w-7xl px-4 py-16 sm:px-6 lg:px-8">
      <div className="mx-auto mb-12 max-w-2xl text-center">
        <h2 className="text-3xl font-extrabold tracking-tight">{t("landing.featuresTitle")}</h2>
        <p className="mt-2 text-muted-foreground">{t("landing.featuresSubtitle")}</p>
      </div>
      <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
        {items.map((it, i) => (
          <Card key={i} className="transition-shadow hover:shadow-md">
            <CardContent className="p-6">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-primary/10 text-primary">
                {it.icon}
              </div>
              <h3 className="mb-1.5 text-lg font-bold">{it.title}</h3>
              <p className="text-sm leading-relaxed text-muted-foreground">{it.desc}</p>
            </CardContent>
          </Card>
        ))}
      </div>
    </section>
  );
}

/* ------------------------------------------------------------- Partners */

function LandingPartners() {
  const { t } = useTranslation();
  const { carriers } = usePublicData();
  const names = carriers.length
    ? carriers.map((c) => c.nameAr ?? c.nameEn ?? c.code)
    : [t("landing.partnerOTO"), t("landing.partnerSMSA"), t("landing.partnerMock")];
  return (
    <section id="partners" className="bg-muted/30 py-16">
      <div className="mx-auto max-w-7xl px-4 sm:px-6 lg:px-8">
        <div className="mx-auto mb-10 max-w-2xl text-center">
          <h2 className="text-3xl font-extrabold tracking-tight">{t("landing.partnersTitle")}</h2>
          <p className="mt-2 text-muted-foreground">{t("landing.partnersSubtitle")}</p>
        </div>
        <div className="flex flex-wrap items-center justify-center gap-4">
          {names.map((n, i) => (
            <div
              key={i}
              className="flex h-20 w-44 items-center justify-center rounded-2xl border border-border bg-background px-6 text-center shadow-sm"
            >
              <span className="text-base font-bold text-foreground">{n}</span>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* --------------------------------------------------------------- Footer */

function LandingFooter() {
  const { t } = useTranslation();
  const navigate = useRouterStore((s) => s.navigate);
  return (
    <footer className="mt-auto bg-[#16120F] text-white/80">
      <div className="mx-auto grid max-w-7xl gap-8 px-4 py-12 sm:px-6 md:grid-cols-4 lg:px-8">
        <div className="md:col-span-2">
          <div className="mb-3">
            <Logo size={40} variant="light" />
          </div>
          <p className="max-w-sm text-sm leading-relaxed text-white/70">
            {t("landing.footerAbout")}
          </p>
        </div>
        <div>
          <h4 className="mb-3 text-sm font-bold text-white">{t("landing.footerPlatform")}</h4>
          <ul className="space-y-2 text-sm">
            <li><a href="#quote" className="hover:text-white">{t("landing.navQuote")}</a></li>
            <li><a href="#track" className="hover:text-white">{t("landing.navTrack")}</a></li>
            <li><a href="#features" className="hover:text-white">{t("landing.navFeatures")}</a></li>
          </ul>
        </div>
        <div>
          <h4 className="mb-3 text-sm font-bold text-white">{t("landing.footerContact")}</h4>
          <ul className="space-y-2 text-sm">
            <li className="flex items-center gap-2"><Phone className="h-4 w-4" /> 920000000</li>
            <li className="flex items-center gap-2"><Mail className="h-4 w-4" /> support@masarx.sa</li>
          </ul>
          <Button
            variant="secondary"
            size="sm"
            className="mt-4 bg-white text-[#DC622F] hover:bg-white/90"
            onClick={() => navigate("register")}
          >
            {t("landing.createAccount")}
          </Button>
        </div>
      </div>
      <div className="border-t border-white/10 py-4 text-center text-xs text-white/50">
        © {new Date().getFullYear()} {t("common.brandName")} — {t("landing.footerRights")}
      </div>
    </footer>
  );
}
