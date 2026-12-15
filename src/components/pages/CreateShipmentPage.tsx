"use client";

import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Calculator,
  Check,
  CheckCircle2,
  ChevronDown,
  Loader2,
  MapPin,
  Minus,
  Package,
  Pencil,
  Phone,
  Plus,
  Search,
  Send,
  Store,
  Trash2,
  UserRound,
  Weight,
} from "lucide-react";
import { toast } from "sonner";
import { useRouterStore } from "@/store/routerStore";
import { useAuth } from "@/hooks/useAuth";
import { shipmentsApi, publicApi, carrierCapabilitiesApi } from "@/lib/api/services";
import { usePublicData, useCustomers } from "@/hooks/useData";
import { ApiClientError } from "@/lib/api/client";
import { PageHeader, BackButton } from "@/components/common/PageHeader";
import { QuickCodeLookup } from "@/components/common/QuickCodeLookup";
import { AwbWaybillModal } from "@/components/common/AwbWaybillModal";
import {
  ProfileRestrictionAlert,
  useIsProfileRestricted,
} from "@/components/common/ProfileRestrictionAlert";
import { ProfileRestrictionModal } from "@/components/common/ProfileRestrictionModal";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { formatSAR, halToSar } from "@/lib/format";
import { useShipmentPrefillStore } from "@/store/shipmentPrefillStore";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n";
import type {
  CarrierCapabilityResponse,
  City,
  CreateShipmentRequest,
  Customer,
  PaymentMode,
  QuoteResponse,
  QuoteResult,
  Shipment,
  ShipmentPackage,
} from "@/types/api";

/* ============================================================================
 * Wizard model — 3 steps: 01 Sender → 02 Receiver → 03 Package & pricing.
 * ==========================================================================*/

type WizardStep = 1 | 2 | 3;

/** What the sender/receiver step is currently showing. */
type ContactView = "list" | "manual" | "summary";

/** Default dimensions (cm) + weight (grams) applied by the size chips. */
interface PackageSizePreset {
  key: "small" | "medium" | "large";
  length: number;
  width: number;
  height: number;
  weightGrams: number;
}

const PACKAGE_SIZE_PRESETS: PackageSizePreset[] = [
  { key: "small", length: 20, width: 15, height: 10, weightGrams: 1000 },
  { key: "medium", length: 35, width: 25, height: 20, weightGrams: 3000 },
  { key: "large", length: 50, width: 40, height: 30, weightGrams: 7000 },
];

/** A chip stays highlighted only while the package dims still match it. */
const matchesPreset = (pkg: ShipmentPackage, preset: PackageSizePreset) =>
  Number(pkg.length) === preset.length &&
  Number(pkg.width) === preset.width &&
  Number(pkg.height) === preset.height;

/** Quick COD amount chips (SAR). */
const COD_QUICK_AMOUNTS = [50, 100, 200, 500] as const;

const normalizeQuery = (value: string) => value.trim().toLowerCase();

/* ============================================================================
 * Stepper — numbered circles joined by a line; active uses var(--brand).
 * ==========================================================================*/

function WizardStepper({
  step,
  titles,
  onStepSelect,
}: {
  step: WizardStep;
  titles: [string, string, string];
  onStepSelect: (step: WizardStep) => void;
}) {
  return (
    <nav
      aria-label="Shipment wizard progress"
      className="flex flex-1 min-w-0 items-start"
    >
      {titles.map((title, i) => {
        const n = (i + 1) as WizardStep;
        const done = step > n;
        const current = step === n;
        const clickable = done;
        return (
          <Fragment key={n}>
            {i > 0 && (
              <div
                aria-hidden="true"
                className={cn(
                  "mt-[17px] h-0.5 min-w-4 flex-1 rounded-full transition-colors",
                  step >= n ? "bg-[var(--brand)]" : "bg-border"
                )}
              />
            )}
            <button
              type="button"
              disabled={!clickable}
              aria-current={current ? "step" : undefined}
              onClick={() => clickable && onStepSelect(n)}
              className={cn(
                "flex w-16 flex-col items-center gap-1.5 rounded-lg py-1 transition-opacity sm:w-24",
                clickable ? "cursor-pointer hover:opacity-80" : "cursor-default"
              )}
            >
              <span
                className={cn(
                  "flex h-9 w-9 items-center justify-center rounded-full border-2 text-sm font-bold transition-all",
                  done && "border-[var(--brand)] bg-[var(--brand)] text-white",
                  current &&
                    "border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)] ring-4 ring-[var(--brand)]/15",
                  !done && !current && "border-border text-muted-foreground"
                )}
              >
                {done ? (
                  <Check className="h-4 w-4" aria-hidden="true" />
                ) : (
                  <span dir="ltr" className="tabular-nums">
                    0{n}
                  </span>
                )}
              </span>
              <span
                className={cn(
                  "text-center text-[11px] leading-tight sm:text-xs",
                  current
                    ? "font-bold text-[var(--brand)]"
                    : done
                      ? "font-medium text-foreground"
                      : "text-muted-foreground"
                )}
              >
                {title}
              </span>
            </button>
          </Fragment>
        );
      })}
    </nav>
  );
}

/* ============================================================================
 * Contact step (shared by Sender / Receiver) — contacts-first experience:
 * pick a saved contact card, or switch to manual entry. Once the required
 * fields are complete a compact "selected" summary is shown.
 * ==========================================================================*/

interface ContactStepProps {
  title: string;
  description: string;
  icon: React.ReactNode;
  view: ContactView;
  onViewChange: (view: ContactView) => void;
  /** Pre-filtered (type + search) contact list. */
  contacts: Customer[];
  hasAnyContacts: boolean;
  contactsLoading: boolean;
  search: string;
  onSearchChange: (value: string) => void;
  selectedContactId: string | null;
  onSelectContact: (contact: Customer) => void;
  name: string;
  onNameChange: (value: string) => void;
  phone: string;
  onPhoneChange: (value: string) => void;
  cityId: string;
  onCityChange: (value: string) => void;
  address: string;
  onAddressChange: (value: string) => void;
  addressCode: string;
  onAddressCodeChange: (value: string) => void;
  cities: City[];
  flash: boolean;
  token: string | null;
  target: "sender" | "receiver";
  onLookupResolved: (contact: Customer, code: string) => void;
}

function ContactStep({
  title,
  description,
  icon,
  view,
  onViewChange,
  contacts,
  hasAnyContacts,
  contactsLoading,
  search,
  onSearchChange,
  selectedContactId,
  onSelectContact,
  name,
  onNameChange,
  phone,
  onPhoneChange,
  cityId,
  onCityChange,
  address,
  onAddressChange,
  addressCode,
  onAddressCodeChange,
  cities,
  flash,
  token,
  target,
  onLookupResolved,
}: ContactStepProps) {
  const { t, locale } = useTranslation();

  const cityLabel = (id: string) =>
    cities.find((c) => c.id === id)?.[locale === "en" ? "nameEn" : "nameAr"] ||
    "—";

  const contactCityLabel = (c: Customer) => {
    const primary =
      locale === "en"
        ? (typeof c.cityEn === "string" && c.cityEn) || c.city || c.cityName
        : c.city || c.cityName;
    return primary || (c.cityId ? cityLabel(c.cityId) : "");
  };

  const avatarLetter = (value: string) => (value.trim()[0] ?? "؟").toUpperCase();

  const selectedCity = cityId ? cityLabel(cityId) : "";

  return (
    <section aria-label={title} className="space-y-4">
      {/* Step intro */}
      <div className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[var(--brand)]/10 text-[var(--brand)]">
          {icon}
        </span>
        <div className="min-w-0">
          <h2 className="text-lg font-bold text-foreground sm:text-xl">
            {title}
          </h2>
          <p className="text-sm text-muted-foreground">{description}</p>
        </div>
      </div>

      <Card
        className={cn(
          "transition-all",
          flash && "border-emerald-400 ring-2 ring-emerald-500/50"
        )}
      >
        <CardContent className="space-y-4 p-3 sm:p-6">
          {view === "summary" ? (
            /* ---------- Selected contact summary ---------- */
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <Badge className="gap-1 border-0 bg-emerald-100 text-emerald-800 dark:bg-emerald-900/40 dark:text-emerald-200">
                  <CheckCircle2 className="h-3 w-3" aria-hidden="true" />
                  {t("createShipmentPage.selectedContact")}
                </Badge>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="ms-auto h-8 gap-1.5"
                  onClick={() => onViewChange("list")}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  {t("createShipmentPage.changeSelection")}
                </Button>
              </div>
              <div className="flex items-start gap-3 rounded-2xl border-2 border-[var(--brand)]/25 bg-[var(--brand)]/[0.04] p-3 sm:p-4">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[var(--brand)] text-base font-bold text-white">
                  {avatarLetter(name)}
                </span>
                <div className="min-w-0 flex-1 space-y-1.5">
                  <p className="truncate text-sm font-bold text-foreground">
                    {name}
                  </p>
                  <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                    <Phone className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <bdi dir="ltr">{phone}</bdi>
                  </p>
                  {selectedCity && (
                    <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <MapPin className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      {selectedCity}
                    </p>
                  )}
                  {address.trim() && (
                    <p className="flex items-start gap-1.5 text-xs text-muted-foreground">
                      <Store className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                      <span className="line-clamp-2">{address}</span>
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <Fragment>
              {/* ---------- SPL short-code lookup (kept) ---------- */}
              <QuickCodeLookup token={token} target={target} onResolved={onLookupResolved} />

              {view === "list" ? (
                /* ---------- Saved contacts browser ---------- */
                <div className="space-y-3">
                  {hasAnyContacts && (
                    <div className="relative">
                      <Search
                        className="absolute start-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground"
                        aria-hidden="true"
                      />
                      <Input
                        value={search}
                        onChange={(e) => onSearchChange(e.target.value)}
                        className="bg-background ps-9"
                        placeholder={
                          locale === "en"
                            ? "Search by name, phone or city"
                            : "ابحث بالاسم أو الجوال أو المدينة"
                        }
                        aria-label={
                          locale === "en"
                            ? "Search saved contacts"
                            : "البحث في جهات الاتصال المحفوظة"
                        }
                      />
                    </div>
                  )}

                  <div
                    className="scrollbar-thin grid max-h-[19rem] grid-cols-1 content-start gap-2 overflow-y-auto pe-1 sm:max-h-[24rem] sm:grid-cols-2"
                    aria-label={t("createShipmentPage.selectFromContacts")}
                  >
                    {contactsLoading && contacts.length === 0
                      ? [0, 1, 2, 3].map((i) => (
                          <div
                            key={i}
                            className="flex h-[68px] animate-pulse items-center gap-3 rounded-xl border border-border bg-muted/40 p-3"
                            aria-hidden="true"
                          />
                        ))
                      : contacts.map((c) => {
                          const selected = selectedContactId === c.id;
                          return (
                            <button
                              key={c.id}
                              type="button"
                              aria-pressed={selected}
                              onClick={() => onSelectContact(c)}
                              className={cn(
                                "group flex w-full items-center gap-3 rounded-xl border-2 p-3 text-start transition-all active:scale-[0.99]",
                                selected
                                  ? "border-[var(--brand)] bg-[var(--brand)]/5 shadow-sm"
                                  : "border-border bg-card hover:border-[var(--brand)]/40 hover:shadow-sm"
                              )}
                            >
                              <span
                                className={cn(
                                  "flex h-10 w-10 shrink-0 items-center justify-center rounded-full text-sm font-bold transition-colors",
                                  selected
                                    ? "bg-[var(--brand)] text-white"
                                    : "bg-[var(--brand)]/10 text-[var(--brand)]"
                                )}
                              >
                                {avatarLetter(c.name ?? c.fullName ?? "")}
                              </span>
                              <span className="min-w-0 flex-1">
                                <span className="block truncate text-sm font-semibold text-foreground">
                                  {c.name ?? c.fullName ?? "—"}
                                </span>
                                <span className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                                  {c.phone && (
                                    <span className="inline-flex items-center gap-1">
                                      <Phone className="h-3 w-3" aria-hidden="true" />
                                      <bdi dir="ltr">{c.phone}</bdi>
                                    </span>
                                  )}
                                  {contactCityLabel(c) && (
                                    <span className="inline-flex items-center gap-1">
                                      <MapPin className="h-3 w-3" aria-hidden="true" />
                                      {contactCityLabel(c)}
                                    </span>
                                  )}
                                </span>
                              </span>
                              {selected ? (
                                <CheckCircle2
                                  className="h-5 w-5 shrink-0 text-[var(--brand)]"
                                  aria-hidden="true"
                                />
                              ) : (
                                <span
                                  className="h-5 w-5 shrink-0 rounded-full border-2 border-border transition-colors group-hover:border-[var(--brand)]/50"
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })}
                    {!contactsLoading && contacts.length === 0 && (
                      <div className="flex col-span-1 flex-col items-center justify-center gap-2 py-8 text-center sm:col-span-2">
                        <span className="flex h-12 w-12 items-center justify-center rounded-full bg-muted">
                          <UserRound
                            className="h-6 w-6 text-muted-foreground"
                            aria-hidden="true"
                          />
                        </span>
                        <p className="text-sm text-muted-foreground">
                          {search.trim()
                            ? locale === "en"
                              ? "No contacts match your search"
                              : "لا توجد نتائج مطابقة للبحث"
                            : t("createShipmentPage.noContactsFound")}
                        </p>
                      </div>
                    )}
                  </div>

                  <Button
                    type="button"
                    variant="outline"
                    className="h-11 w-full gap-2"
                    onClick={() => onViewChange("manual")}
                  >
                    <Pencil className="h-4 w-4" aria-hidden="true" />
                    {t("createShipmentPage.addManually")}
                  </Button>
                </div>
              ) : (
                /* ---------- Manual entry ---------- */
                <div className="space-y-4">
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    className="h-8 gap-1.5 text-muted-foreground"
                    onClick={() => onViewChange("list")}
                  >
                    <Search className="h-3.5 w-3.5" aria-hidden="true" />
                    {t("createShipmentPage.selectFromContacts")}
                  </Button>

                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 sm:gap-4">
                    <div className="space-y-2">
                      <Label htmlFor={`${target}-name`}>
                        {target === "sender"
                          ? t("createShipmentPage.senderNameLabel")
                          : t("createShipmentPage.receiverNameLabel")}
                      </Label>
                      <Input
                        id={`${target}-name`}
                        value={name}
                        onChange={(e) => onNameChange(e.target.value)}
                        placeholder={
                          target === "sender"
                            ? t("createShipmentPage.senderNamePlaceholder")
                            : t("createShipmentPage.receiverNamePlaceholder")
                        }
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`${target}-phone`}>
                        {target === "sender"
                          ? t("createShipmentPage.senderPhoneLabel")
                          : t("createShipmentPage.receiverPhoneLabel")}
                      </Label>
                      <Input
                        id={`${target}-phone`}
                        type="tel"
                        inputMode="tel"
                        value={phone}
                        onChange={(e) => onPhoneChange(e.target.value)}
                        placeholder="05XXXXXXXX"
                        dir="ltr"
                      />
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`${target}-city`}>
                        {target === "sender"
                          ? t("createShipmentPage.senderCityLabel")
                          : t("createShipmentPage.receiverCityLabel")}
                      </Label>
                      <Select value={cityId} onValueChange={onCityChange}>
                        <SelectTrigger id={`${target}-city`}>
                          <SelectValue
                            placeholder={t("createShipmentPage.selectCityPlaceholder")}
                          />
                        </SelectTrigger>
                        <SelectContent>
                          {cities.map((c) => (
                            <SelectItem key={c.id} value={c.id}>
                              {locale === "en"
                                ? `${c.nameEn || c.nameAr}${c.regionEn || c.regionAr ? ` — ${c.regionEn || c.regionAr}` : ""}`
                                : `${c.nameAr} — ${c.regionAr}`}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                    <div className="space-y-2">
                      <Label htmlFor={`${target}-code`}>
                        {locale === "en"
                          ? "Postal / short code (optional)"
                          : "الرمز البريدي / المختصر (اختياري)"}
                      </Label>
                      <Input
                        id={`${target}-code`}
                        value={addressCode}
                        onChange={(e) => onAddressCodeChange(e.target.value)}
                        placeholder={locale === "en" ? "e.g. RRMA2929" : "مثال: RRMA2929"}
                        dir="ltr"
                        className="font-mono"
                      />
                    </div>
                    <div className="space-y-2 sm:col-span-2">
                      <Label htmlFor={`${target}-address`}>
                        {target === "sender"
                          ? t("createShipmentPage.senderAddressLabel")
                          : t("createShipmentPage.receiverAddressLabel")}
                      </Label>
                      <Input
                        id={`${target}-address`}
                        value={address}
                        onChange={(e) => onAddressChange(e.target.value)}
                        placeholder={t("createShipmentPage.addressPlaceholder")}
                      />
                    </div>
                  </div>
                </div>
              )}
            </Fragment>
          )}
        </CardContent>
      </Card>
    </section>
  );
}

/* ============================================================================
 * Package editor — size chips + quantity stepper + weight + dims + desc.
 * ==========================================================================*/

function PackageEditor({
  pkg,
  index,
  expanded,
  canRemove,
  onToggle,
  onRemove,
  onUpdate,
}: {
  pkg: ShipmentPackage;
  index: number;
  expanded: boolean;
  canRemove: boolean;
  onToggle: () => void;
  onRemove: () => void;
  onUpdate: (patch: Partial<ShipmentPackage>) => void;
}) {
  const { t, locale } = useTranslation();
  const quantity = Math.max(1, Number(pkg.quantity ?? 1));

  // ── Decimal-friendly weight/dims editing ──────────────────────────────────
  // The store keeps grams/integers, but the user types "2.5". Round-tripping
  // the raw text through grams on every keystroke eats the decimal separator
  // ("2." → renders "2" → "2.5" becomes "25"). Keep the raw string in local
  // state, push the parsed value, and only re-sync the text when the value
  // changes from the OUTSIDE (size chips / prefill), never from our own typing.
  const [weightText, setWeightText] = useState(() =>
    pkg.weightGrams ? (pkg.weightGrams / 1000).toString() : ""
  );
  const emittedGrams = useRef<number>(pkg.weightGrams ?? 0);
  useEffect(() => {
    const grams = pkg.weightGrams ?? 0;
    if (grams !== emittedGrams.current) {
      emittedGrams.current = grams;
      setWeightText(grams ? (grams / 1000).toString() : "");
    }
  }, [pkg.weightGrams]);
  const commitWeight = (raw: string) => {
    setWeightText(raw);
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed === ".") {
      emittedGrams.current = 0;
      onUpdate({ weightGrams: 0 });
      return;
    }
    const kg = Number(trimmed);
    if (!Number.isFinite(kg) || kg < 0) return;
    const grams = Math.round(kg * 1000);
    emittedGrams.current = grams;
    onUpdate({ weightGrams: grams });
  };
  const normalizeWeightText = () => {
    const grams = pkg.weightGrams ?? 0;
    setWeightText(grams ? (grams / 1000).toString() : "");
  };

  const [dimTexts, setDimTexts] = useState<Record<"length" | "width" | "height", string>>(() => ({
    length: pkg.length != null ? String(pkg.length) : "",
    width: pkg.width != null ? String(pkg.width) : "",
    height: pkg.height != null ? String(pkg.height) : "",
  }));
  const emittedDims = useRef({
    length: pkg.length,
    width: pkg.width,
    height: pkg.height,
  });
  useEffect(() => {
    const changed = (Object.keys(emittedDims.current) as Array<"length" | "width" | "height">)
      .some((key) => pkg[key] !== emittedDims.current[key]);
    if (!changed) return;
    emittedDims.current = { length: pkg.length, width: pkg.width, height: pkg.height };
    setDimTexts({
      length: pkg.length != null ? String(pkg.length) : "",
      width: pkg.width != null ? String(pkg.width) : "",
      height: pkg.height != null ? String(pkg.height) : "",
    });
  }, [pkg.length, pkg.width, pkg.height]);
  const commitDim = (key: "length" | "width" | "height", raw: string) => {
    setDimTexts((current) => ({ ...current, [key]: raw }));
    const trimmed = raw.trim();
    if (trimmed === "" || trimmed === ".") {
      emittedDims.current[key] = undefined;
      onUpdate({ [key]: undefined } as Partial<ShipmentPackage>);
      return;
    }
    const parsed = Number(trimmed);
    if (!Number.isFinite(parsed) || parsed < 0) return;
    const rounded = Math.max(1, Math.round(parsed));
    emittedDims.current[key] = rounded;
    onUpdate({ [key]: rounded } as Partial<ShipmentPackage>);
  };
  const normalizeDimText = (key: "length" | "width" | "height") => {
    const value = pkg[key];
    setDimTexts((current) => ({ ...current, [key]: value != null ? String(value) : "" }));
  };

  const sizeLabel = (key: PackageSizePreset["key"]) =>
    key === "small"
      ? t("createShipmentPage.packageSmall")
      : key === "medium"
        ? t("createShipmentPage.packageMedium")
        : t("createShipmentPage.packageLarge");

  if (!expanded) {
    return (
      <div className="flex items-center gap-1 rounded-xl border border-border bg-card px-2 py-2 shadow-sm transition-all hover:border-[var(--brand)]/40">
        <button
          type="button"
          onClick={onToggle}
          className="flex min-w-0 flex-1 flex-wrap items-center gap-x-3 gap-y-2 rounded-lg px-1 py-0.5 text-start"
        >
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[var(--brand)]/10 text-[var(--brand)]">
            <Package className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0 flex-1">
            <span className="block truncate text-sm font-semibold text-foreground">
              {pkg.description || (locale === "en" ? `Package ${index + 1}` : `القطعة ${index + 1}`)}
            </span>
            <span className="mt-0.5 block text-[11px] text-muted-foreground">
              {locale === "en" ? `Package ${index + 1}` : `القطعة ${index + 1}`} ·{" "}
              {quantity} × {(Number(pkg.weightGrams) / 1000).toFixed(2)}{" "}
              {t("common.kg")}
              {Number(pkg.length) > 0 && Number(pkg.width) > 0 && Number(pkg.height) > 0
                ? ` · ${pkg.length} × ${pkg.width} × ${pkg.height} ${locale === "en" ? "cm" : "سم"}`
                : ""}
            </span>
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-muted px-2 py-1 text-[11px] font-medium text-muted-foreground">
            <Weight className="h-3 w-3" aria-hidden="true" />
            {((Number(pkg.weightGrams) * quantity) / 1000).toFixed(2)} {t("common.kg")}
          </span>
          <Pencil
            className="h-3.5 w-3.5 shrink-0 text-muted-foreground"
            aria-hidden="true"
          />
        </button>
        {canRemove && (
          <button
            type="button"
            onClick={onRemove}
            className="rounded-md p-2 text-destructive transition-colors hover:bg-destructive/10"
            aria-label={`${t("createShipmentPage.removePackageAria")} — ${locale === "en" ? `Package ${index + 1}` : `القطعة ${index + 1}`}`}
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
          </button>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-xl border-2 border-[var(--brand)]/25 bg-muted/20 p-3 shadow-sm sm:p-4">
      <div className="flex items-center justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-semibold text-foreground">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg bg-[var(--brand)]/10 text-xs font-bold text-[var(--brand)] tabular-nums" dir="ltr">
            {index + 1}
          </span>
          {locale === "en" ? `Package ${index + 1}` : `القطعة ${index + 1}`}
        </p>
        <div className="flex items-center gap-1">
          {canRemove && (
            <button
              type="button"
              onClick={onRemove}
              className="rounded-md p-2 text-destructive transition-colors hover:bg-destructive/10"
              aria-label={`${t("createShipmentPage.removePackageAria")} — ${locale === "en" ? `Package ${index + 1}` : `القطعة ${index + 1}`}`}
            >
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            onClick={onToggle}
            className="rounded-md p-2 text-muted-foreground transition-colors hover:bg-muted"
            aria-label={`${locale === "en" ? `Collapse package ${index + 1}` : `إغلاق محرر القطعة ${index + 1}`}`}
          >
            <ChevronDown className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Size chips — apply default dims + weight, still editable below */}
      <div className="space-y-1.5">
        <Label className="text-xs font-medium">
          {t("createShipmentPage.packageSizeLabel")}
        </Label>
        <div className="grid grid-cols-3 gap-2">
          {PACKAGE_SIZE_PRESETS.map((preset) => {
            const active = matchesPreset(pkg, preset);
            return (
              <button
                key={preset.key}
                type="button"
                aria-pressed={active}
                onClick={() =>
                  onUpdate({
                    length: preset.length,
                    width: preset.width,
                    height: preset.height,
                    weightGrams: preset.weightGrams,
                  })
                }
                className={cn(
                  "flex flex-col items-center gap-1 rounded-xl border-2 px-1 py-2.5 transition-all active:scale-[0.98]",
                  active
                    ? "border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)]"
                    : "border-border bg-card text-foreground hover:border-[var(--brand)]/40"
                )}
              >
                <span className="flex h-8 items-end justify-center">
                  <span
                    aria-hidden="true"
                    className={cn(
                      "block rounded-[4px] border-2 border-current",
                      preset.key === "small" && "h-4 w-5",
                      preset.key === "medium" && "h-6 w-7",
                      preset.key === "large" && "h-8 w-10"
                    )}
                  />
                </span>
                <span className="text-xs font-semibold">{sizeLabel(preset.key)}</span>
                <span className="text-[10px] tabular-nums text-muted-foreground" dir="ltr">
                  {preset.length}×{preset.width}×{preset.height}
                </span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Quantity stepper + weight */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label className="text-xs font-medium">
            {t("createShipmentPage.packageQuantityLabel")}
          </Label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => onUpdate({ quantity: Math.max(1, quantity - 1) })}
              disabled={quantity <= 1}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-input bg-card text-foreground transition-all hover:border-[var(--brand)]/50 active:scale-95 disabled:opacity-40"
              aria-label={locale === "en" ? "Decrease quantity" : "إنقاص الكمية"}
            >
              <Minus className="h-4 w-4" aria-hidden="true" />
            </button>
            <span
              className="flex h-11 min-w-14 flex-1 items-center justify-center rounded-xl border border-input bg-background text-lg font-bold tabular-nums text-foreground"
              dir="ltr"
              aria-live="polite"
            >
              {quantity}
            </span>
            <button
              type="button"
              onClick={() => onUpdate({ quantity: Math.min(999, quantity + 1) })}
              className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-input bg-card text-foreground transition-all hover:border-[var(--brand)]/50 active:scale-95"
              aria-label={locale === "en" ? "Increase quantity" : "زيادة الكمية"}
            >
              <Plus className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="space-y-1.5">
          <Label htmlFor={`pkg-weight-${index}`} className="text-xs font-medium">
            {t("createShipmentPage.packageWeightLabel")}
          </Label>
          <Input
            id={`pkg-weight-${index}`}
            type="text"
            inputMode="decimal"
            value={weightText}
            onChange={(e) => commitWeight(e.target.value)}
            onBlur={normalizeWeightText}
            dir="ltr"
            placeholder="2.5"
            className="h-11"
          />
        </div>
      </div>

      {/* Description */}
      <div className="space-y-1.5">
        <Label htmlFor={`pkg-desc-${index}`} className="text-xs font-medium">
          {t("createShipmentPage.packageDescLabel")}
        </Label>
        <Input
          id={`pkg-desc-${index}`}
          value={pkg.description ?? ""}
          onChange={(e) => onUpdate({ description: e.target.value })}
          placeholder={t("createShipmentPage.packageDescPlaceholder")}
        />
      </div>

      {/* Dimensions (editable — chips prefill them) */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            ["length", "createShipmentPage.lengthCmLabel"],
            ["width", "createShipmentPage.widthCmLabel"],
            ["height", "createShipmentPage.heightCmLabel"],
          ] as const
        ).map(([key, labelKey]) => (
          <div key={key} className="space-y-1.5">
            <Label htmlFor={`pkg-${key}-${index}`} className="text-xs">
              {t(labelKey)}
            </Label>
            <Input
              id={`pkg-${key}-${index}`}
              type="text"
              inputMode="numeric"
              value={dimTexts[key]}
              onChange={(e) => commitDim(key, e.target.value)}
              onBlur={() => normalizeDimText(key)}
              dir="ltr"
              placeholder={t("common.optional")}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

/* ============================================================================
 * Create shipment page — 3-step wizard:
 *   01 Sender (contacts-first) → 02 Receiver (contacts-first) →
 *   03 Package (size + quantity) + delivery/payment + carrier quotes + create.
 * ==========================================================================*/

export function CreateShipmentPage() {
  const navigate = useRouterStore((s) => s.navigate);
  const { token } = useAuth();
  const { cities, carriers } = usePublicData();
  const { list: contacts, loading: contactsLoading } = useCustomers(token);
  const consumePrefill = useShipmentPrefillStore((s) => s.consumePrefill);
  const routeParams = useRouterStore((s) => s.params);
  const isProfileRestricted = useIsProfileRestricted();
  const { t, locale } = useTranslation();
  // Restriction modal: opens immediately when a restricted user lands on this
  // page (and re-opens if they click Create while still restricted) so they
  // cannot issue a shipment until verification is done.
  const [restrictionOpen, setRestrictionOpen] = useState(isProfileRestricted);

  /* ---------- Wizard state ---------- */
  const [step, setStep] = useState<WizardStep>(1);
  const [senderView, setSenderView] = useState<ContactView>("list");
  const [receiverView, setReceiverView] = useState<ContactView>("list");
  const [senderContactId, setSenderContactId] = useState<string | null>(null);
  const [receiverContactId, setReceiverContactId] = useState<string | null>(null);
  const [senderSearch, setSenderSearch] = useState("");
  const [receiverSearch, setReceiverSearch] = useState("");
  const wizardTopRef = useRef<HTMLDivElement | null>(null);

  /* ---------- Sender ---------- */
  const [senderCityId, setSenderCityId] = useState(() => String(routeParams.originCityId ?? ""));
  const [senderName, setSenderName] = useState("");
  const [senderPhone, setSenderPhone] = useState("");
  const [senderAddress, setSenderAddress] = useState("");
  const [senderAddressCode, setSenderAddressCode] = useState("");

  /* ---------- Receiver ---------- */
  const [receiverCityId, setReceiverCityId] = useState(() => String(routeParams.destCityId ?? ""));
  const [receiverName, setReceiverName] = useState("");
  const [receiverPhone, setReceiverPhone] = useState("");
  const [receiverAddress, setReceiverAddress] = useState("");
  const [receiverAddressCode, setReceiverAddressCode] = useState("");

  /* ---------- Shipment ---------- */
  const [paymentMode, setPaymentMode] = useState<PaymentMode>("PREPAID");
  const [codAmount, setCodAmount] = useState("");
  const [legalAcknowledged, setLegalAcknowledged] = useState(false);
  const [packages, setPackages] = useState<ShipmentPackage[]>(() => {
    const weightKg = Number(routeParams.weightKg);
    return [{
      weightGrams: Number.isFinite(weightKg) && weightKg > 0 ? Math.round(weightKg * 1000) : 1000,
      description: t("dashboard.quoteWidget.parcelDefaultDesc"),
      quantity: 1,
    }];
  });

  // Preferred carrier passed from the dashboard quick-quote widget
  // ("اشحن بهذا العرض") — kept in a ref so handleQuote can preselect the
  // matching offer instead of silently dropping the user's choice.
  const preferredCarrierCodeRef = useRef(String(routeParams.carrierCode ?? ""));

  /* ---------- Quote state ---------- */
  const [quoting, setQuoting] = useState(false);
  const [quotes, setQuotes] = useState<QuoteResult[]>([]);
  const [selectedQuote, setSelectedQuote] = useState<QuoteResult | null>(null);
  const [creating, setCreating] = useState(false);
  const [carrierSchemaState, setCarrierSchemaState] = useState<{
    code: string;
    data?: CarrierCapabilityResponse;
    error?: string;
  } | null>(null);
  const [carrierFieldValuesState, setCarrierFieldValuesState] = useState<{
    code: string;
    values: Record<string, string | number | boolean>;
  } | null>(null);

  // AWB modal — opens automatically after successful shipment creation
  const [awbShipment, setAwbShipment] = useState<Shipment | null>(null);
  const [awbOpen, setAwbOpen] = useState(false);

  // Flash state for SPL lookup success
  const [senderFlash, setSenderFlash] = useState(false);
  const [receiverFlash, setReceiverFlash] = useState(false);

  // Multi-package expansion state (presentation only).
  const [expandedPackageIndex, setExpandedPackageIndex] = useState<number | null>(0);

  /* ---------- Prefill from the address lookup page (kept) ---------- */
  // The address lookup page hands off one contact in memory. Wait until city
  // data is ready so the lookup can resolve a city name when no cityId exists.
  useEffect(() => {
    if (cities.length === 0) return;
    const prefill = consumePrefill();
    if (!prefill) return;
    queueMicrotask(() => {
      const { contact, target, code } = prefill;
      const city = contact.cityId
        ? cities.find((item) => item.id === contact.cityId)
        : cities.find((item) => item.nameAr === contact.city || item.nameEn === contact.city);
      if (target === "sender") {
        setSenderName(contact.name ?? contact.fullName ?? "");
        setSenderPhone(contact.phone ?? "");
        setSenderAddress(contact.address ?? "");
        setSenderAddressCode(code);
        if (city) setSenderCityId(city.id);
        setSenderContactId(contact.id ?? null);
        setSenderView("summary");
        setSenderFlash(true);
      } else {
        setReceiverName(contact.name ?? contact.fullName ?? "");
        setReceiverPhone(contact.phone ?? "");
        setReceiverAddress(contact.address ?? "");
        setReceiverAddressCode(code);
        if (city) setReceiverCityId(city.id);
        setReceiverContactId(contact.id ?? null);
        setReceiverView("summary");
        setReceiverFlash(true);
        // Land on the receiver step so the filled contact is visible.
        setStep(2);
      }
      window.setTimeout(() => {
        setSenderFlash(false);
        setReceiverFlash(false);
      }, 1500);
    });
  }, [cities, consumePrefill]);

  /* ---------- Carrier capability schema (kept) ---------- */
  const selectedCarrierCode = selectedQuote?.carrierCode ?? carriers.find((item) => item.id === selectedQuote?.carrierId)?.code;
  const hasCurrentCarrierSchema = carrierSchemaState?.code === selectedCarrierCode;
  const carrierSchema = hasCurrentCarrierSchema ? carrierSchemaState?.data ?? null : null;
  const missingCarrierCode = Boolean(selectedQuote && !selectedCarrierCode);
  const carrierSchemaError = hasCurrentCarrierSchema
    ? carrierSchemaState?.error ?? null
    : missingCarrierCode ? t("createShipmentPage.errors.missingCarrierCode") : null;
  const carrierSchemaLoading = Boolean(selectedQuote && selectedCarrierCode && carrierSchemaState?.code !== selectedCarrierCode);
  const carrierFieldValues = carrierFieldValuesState?.code === selectedCarrierCode
    ? carrierFieldValuesState?.values ?? {}
    : {};

  const updateCarrierField = (key: string, value: string | number | boolean) => {
    if (!selectedCarrierCode) return;
    setCarrierFieldValuesState((current) => ({
      code: selectedCarrierCode,
      values: {
        ...(current?.code === selectedCarrierCode ? current.values : {}),
        [key]: value,
      },
    }));
  };

  useEffect(() => {
    if (!selectedQuote || !selectedCarrierCode) return;
    const requestedCode = selectedCarrierCode;
    let active = true;
    carrierCapabilitiesApi.get(requestedCode)
      .then((response) => { if (active) setCarrierSchemaState({ code: requestedCode, data: response }); })
      .catch((error) => {
        if (!active) return;
        setCarrierSchemaState({
          code: requestedCode,
          error: error instanceof ApiClientError ? error.message : t("createShipmentPage.errors.loadCarrierFieldsFailed"),
        });
      });
    return () => { active = false; };
  }, [selectedCarrierCode, selectedQuote, t]);

  const carrierFields = carrierSchema?.customFields ?? [];
  const requiredCarrierFieldsMissing = carrierFields.some((field) => {
    if (!field.required) return false;
    const value = carrierFieldValues[field.key];
    return value === undefined || value === null || value === "";
  });
  const invalidCarrierFields = carrierFields.filter((field) => {
    const rawValue = carrierFieldValues[field.key];
    if (rawValue === undefined || rawValue === null || rawValue === "") return false;
    if (field.type === "NUMBER") {
      const numericValue = Number(rawValue);
      return !Number.isFinite(numericValue) ||
        (field.min !== undefined && numericValue < field.min) ||
        (field.max !== undefined && numericValue > field.max);
    }
    if (field.type === "SELECT") {
      return !!field.options?.length && !field.options.some((option) => option.value === String(rawValue));
    }
    if (field.pattern && typeof rawValue === "string") {
      try { return !new RegExp(field.pattern).test(rawValue); } catch { return true; }
    }
    return false;
  });

  /* ---------- Weight aggregation (kept) ---------- */
  const totalWeightGrams = packages.reduce(
    (sum, p) =>
      sum + (Number(p.weightGrams) || 0) * (Number(p.quantity) || 1),
    0
  );
  const totalPieces = packages.reduce(
    (sum, p) => sum + (Number(p.quantity) || 1),
    0
  );
  const invalidPackages = packages.some((p) => {
    const weight = Number(p.weightGrams ?? 0);
    const quantity = Number(p.quantity ?? 1);
    return (
      !Number.isFinite(weight) || weight < 100 ||
      !Number.isInteger(quantity) || quantity < 1 ||
      !String(p.description ?? "").trim()
    );
  });
  const totalVolumetricWeightGrams = packages.reduce((sum, p) => {
    const length = Number(p.length ?? 0);
    const width = Number(p.width ?? 0);
    const height = Number(p.height ?? 0);
    if (!(length > 0 && width > 0 && height > 0)) return sum;
    const quantity = Math.max(1, Number(p.quantity ?? 1));
    return sum + Math.ceil((length * width * height * 1000) / 5000) * quantity;
  }, 0);
  const estimatedChargeableWeightGrams = Math.max(
    totalWeightGrams,
    totalVolumetricWeightGrams
  );

  /* ---------- Package CRUD (kept) ---------- */
  const addPackage = () => {
    setExpandedPackageIndex(packages.length);
    setPackages((p) => [...p, { weightGrams: 1000, description: "", quantity: 1 }]);
  };

  const removePackage = (idx: number) => {
    setPackages((p) => p.filter((_, i) => i !== idx));
    setExpandedPackageIndex((current) => current === idx ? null : current !== null && current > idx ? current - 1 : current);
  };

  const updatePackage = (idx: number, patch: Partial<ShipmentPackage>) =>
    setPackages((p) =>
      p.map((pkg, i) => (i === idx ? { ...pkg, ...patch } : pkg))
    );

  /* ---------- Contact selection (cards replace the old dropdown) ---------- */
  const resolveContactCity = (c: Customer) => {
    if (c.cityId) return c.cityId;
    const city = cities.find(
      (ct) =>
        ct.nameAr === c.city ||
        ct.nameEn === c.city ||
        (Boolean(c.cityName) && (ct.nameAr === c.cityName || ct.nameEn === c.cityName))
    );
    return city?.id ?? "";
  };

  const fillSender = (c: Customer) => {
    setSenderName(c.name ?? c.fullName ?? "");
    setSenderPhone(c.phone ?? "");
    setSenderAddress(c.address ?? "");
    const cityId = resolveContactCity(c);
    if (cityId) setSenderCityId(cityId);
    setSenderContactId(c.id ?? null);
    setSenderView("summary");
  };

  const fillReceiver = (c: Customer) => {
    setReceiverName(c.name ?? c.fullName ?? "");
    setReceiverPhone(c.phone ?? "");
    setReceiverAddress(c.address ?? "");
    const cityId = resolveContactCity(c);
    if (cityId) setReceiverCityId(cityId);
    setReceiverContactId(c.id ?? null);
    setReceiverView("summary");
  };

  /** SPL short-code lookup → fills sender fields + flashes green */
  const handleSenderLookup = (contact: Customer, code: string) => {
    setSenderName(contact.name ?? contact.fullName ?? "");
    setSenderPhone(contact.phone ?? "");
    setSenderAddress(contact.address ?? "");
    setSenderAddressCode(code);
    const cityId = resolveContactCity(contact);
    if (cityId) setSenderCityId(cityId);
    setSenderContactId(contact.id ?? null);
    setSenderView("summary");
    setSenderFlash(true);
    setTimeout(() => setSenderFlash(false), 1500);
  };

  /** SPL short-code lookup → fills receiver fields + flashes green */
  const handleReceiverLookup = (contact: Customer, code: string) => {
    setReceiverName(contact.name ?? contact.fullName ?? "");
    setReceiverPhone(contact.phone ?? "");
    setReceiverAddress(contact.address ?? "");
    setReceiverAddressCode(code);
    const cityId = resolveContactCity(contact);
    if (cityId) setReceiverCityId(cityId);
    setReceiverContactId(contact.id ?? null);
    setReceiverView("summary");
    setReceiverFlash(true);
    setTimeout(() => setReceiverFlash(false), 1500);
  };

  /* ---------- Contacts browsing (typed + searched) ---------- */
  const senderContacts = useMemo(() => {
    const allowed = contacts.filter(
      (c) => c.type === "SENDER" || c.type === "BOTH" || !c.type
    );
    const q = normalizeQuery(senderSearch);
    if (!q) return allowed;
    return allowed.filter((c) =>
      [c.name, c.fullName, c.phone, c.city, c.cityName, c.address].some(
        (v) => typeof v === "string" && normalizeQuery(v).includes(q)
      )
    );
  }, [contacts, senderSearch]);

  const receiverContacts = useMemo(() => {
    const allowed = contacts.filter(
      (c) => c.type === "RECEIVER" || c.type === "BOTH" || !c.type
    );
    const q = normalizeQuery(receiverSearch);
    if (!q) return allowed;
    return allowed.filter((c) =>
      [c.name, c.fullName, c.phone, c.city, c.cityName, c.address].some(
        (v) => typeof v === "string" && normalizeQuery(v).includes(q)
      )
    );
  }, [contacts, receiverSearch]);

  /* ---------- Step navigation & validation ---------- */
  const senderComplete = Boolean(senderName.trim() && senderPhone.trim() && senderCityId);
  const receiverComplete = Boolean(receiverName.trim() && receiverPhone.trim() && receiverCityId);

  const goToStep = (next: WizardStep) => {
    // A completed side shows its summary when revisited (unless mid-manual-entry).
    if (next === 1 && senderComplete && senderView !== "manual") setSenderView("summary");
    if (next === 2 && receiverComplete && receiverView !== "manual") setReceiverView("summary");
    setStep(next);
    requestAnimationFrame(() => {
      wizardTopRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    });
  };

  const validateStep = (s: WizardStep): boolean => {
    if (s === 1) {
      if (!senderName.trim() || !senderPhone.trim() || !senderCityId) {
        if (!senderName.trim() || !senderPhone.trim()) {
          toast.error(t("createShipmentPage.errors.completeSenderInfo"));
        } else {
          toast.error(t("createShipmentPage.selectCityPlaceholder"));
        }
        // Reveal the form so the user can fix what is missing.
        setSenderView("manual");
        return false;
      }
    }
    if (s === 2) {
      if (!receiverName.trim() || !receiverPhone.trim() || !receiverCityId) {
        if (!receiverName.trim() || !receiverPhone.trim()) {
          toast.error(t("createShipmentPage.errors.completeReceiverInfo"));
        } else {
          toast.error(t("createShipmentPage.selectCityPlaceholder"));
        }
        setReceiverView("manual");
        return false;
      }
    }
    return true;
  };

  const handleNext = () => {
    if (step >= 3) return;
    if (!validateStep(step)) return;
    goToStep((step + 1) as WizardStep);
  };

  const handleBack = () => {
    if (step <= 1) return;
    goToStep((step - 1) as WizardStep);
  };

  /* ---------- Quote (kept) ---------- */
  const handleQuote = async () => {
    if (!senderCityId || !receiverCityId) {
      toast.error(t("createShipmentPage.errors.selectOriginAndDestCities"));
      return;
    }
    if (packages.length === 0 || invalidPackages) {
      toast.error(t("createShipmentPage.errors.invalidPackagesCheck"));
      return;
    }
    if (paymentMode === "COD" && (!Number.isFinite(Number(codAmount)) || Number(codAmount) <= 0)) {
      toast.error(t("createShipmentPage.errors.enterPositiveCodAmount"));
      return;
    }
    setQuoting(true);
    setQuotes([]);
    setSelectedQuote(null);
    try {
      const payload = {
        originCityId: senderCityId,
        destCityId: receiverCityId,
        paymentMode,
        codAmountHal:
          paymentMode === "COD"
            ? Math.round(Number(codAmount || 0) * 100)
            : undefined,
        packages: packages.map((p) => ({
          weightGrams: Number(p.weightGrams ?? 0),
          ...(Number(p.length ?? 0) > 0 ? { length: Number(p.length) } : {}),
          ...(Number(p.width ?? 0) > 0 ? { width: Number(p.width) } : {}),
          ...(Number(p.height ?? 0) > 0 ? { height: Number(p.height) } : {}),
          description: p.description ?? t("dashboard.quoteWidget.parcelDefaultDesc"),
          quantity: Number(p.quantity ?? 1),
        })),
      } as unknown as CreateShipmentRequest;
      const res = token
        ? await shipmentsApi.quote(token, payload as unknown as Parameters<typeof shipmentsApi.quote>[1])
        : await publicApi.quote(payload as unknown as Parameters<typeof publicApi.quote>[0]);
      const arr: QuoteResult[] = Array.isArray(res)
        ? res
        : (res as QuoteResponse)?.quotes ?? [];
      setQuotes(arr);
      if (arr.length > 0) {
        // Prefer the carrier the user picked in the dashboard quick-quote
        // widget; fall back to the first (cheapest) offer.
        const preferred = preferredCarrierCodeRef.current;
        const match =
          preferred && arr.find((q) => q.carrierCode === preferred)
            ? arr.find((q) => q.carrierCode === preferred)!
            : arr[0];
        setSelectedQuote(match);
        toast.success(t("createShipmentPage.errors.quotesFoundToast", { count: arr.length }));
      } else {
        toast.info(t("createShipmentPage.errors.noQuotesForRoute"));
      }
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : t("createShipmentPage.errors.calculateQuoteFailed")
      );
    } finally {
      setQuoting(false);
    }
  };

  /* ---------- Auto-quote when arriving from the dashboard widget ---------- */
  // If the user clicked "اشحن بهذا العرض" on the dashboard, their cities and
  // weight are prefilled and the chosen carrier is in preferredCarrierCodeRef.
  // The moment they reach step 3, run the quote once automatically so the
  // offers (with their carrier preselected) are already on screen.
  const autoQuoteDoneRef = useRef(false);
  const handleQuoteRef = useRef(handleQuote);
  useEffect(() => {
    handleQuoteRef.current = handleQuote;
  });
  useEffect(() => {
    if (step !== 3 || autoQuoteDoneRef.current) return;
    if (quotes.length > 0 || quoting) return;
    if (!preferredCarrierCodeRef.current) return;
    if (!senderCityId || !receiverCityId || invalidPackages) return;
    autoQuoteDoneRef.current = true;
    void handleQuoteRef.current();
  }, [step, quotes.length, quoting, senderCityId, receiverCityId, invalidPackages]);

  /* ---------- Create (kept) ---------- */
  const handleCreate = async () => {
    if (!token) {
      toast.error(t("common.loginFirst"));
      return;
    }
    if (isProfileRestricted) {
      setRestrictionOpen(true);
      return;
    }
    if (!receiverName || !receiverPhone) {
      toast.error(t("createShipmentPage.errors.completeReceiverInfo"));
      return;
    }
    if (!senderName || !senderPhone) {
      toast.error(t("createShipmentPage.errors.completeSenderInfo"));
      return;
    }
    if (!selectedQuote) {
      toast.error(t("createShipmentPage.errors.calculateAndSelectQuoteFirst"));
      return;
    }
    if (invalidPackages) {
      toast.error(t("createShipmentPage.errors.checkPackagesBeforeCreate"));
      return;
    }
    if (paymentMode === "COD" && (!Number.isFinite(Number(codAmount)) || Number(codAmount) <= 0)) {
      toast.error(t("createShipmentPage.errors.enterPositiveCodAmount"));
      return;
    }
    if (!legalAcknowledged) {
      toast.error(t("createShipmentPage.errors.mustAcknowledgeLegal"));
      return;
    }
    if (carrierSchemaLoading || carrierSchemaError) {
      toast.error(t("createShipmentPage.errors.carrierSchemaVerifyFailed"));
      return;
    }
    if (requiredCarrierFieldsMissing) {
      toast.error(t("createShipmentPage.errors.completeRequiredCarrierFields"));
      return;
    }
    if (invalidCarrierFields.length > 0) {
      toast.error(t("createShipmentPage.errors.invalidCarrierFieldValues"));
      return;
    }
    setCreating(true);
    try {
      const normalizedPackages = packages.map((p) => ({
        weightGrams: Number(p.weightGrams ?? 0),
        description: p.description ?? t("dashboard.quoteWidget.parcelDefaultDesc"),
        quantity: Number(p.quantity ?? 1),
        ...(Number(p.length ?? 0) > 0 ? { length: Number(p.length) } : {}),
        ...(Number(p.width ?? 0) > 0 ? { width: Number(p.width) } : {}),
        ...(Number(p.height ?? 0) > 0 ? { height: Number(p.height) } : {}),
      }));
      const payload: CreateShipmentRequest = {
        // Flat sender block — the backend DTO accepts these to override the
        // store's default origin city and stamp the sender on the shipment.
        ...(senderCityId ? { originCityId: senderCityId } : {}),
        ...(senderName.trim() ? { senderName: senderName.trim() } : {}),
        ...(senderPhone.trim() ? { senderPhone: senderPhone.trim() } : {}),
        ...(senderAddress.trim() ? { senderAddress: senderAddress.trim() } : {}),
        ...(senderAddressCode.trim() ? { senderAddressCode: senderAddressCode.trim() } : {}),
        recipient: {
          name: receiverName,
          phone: receiverPhone,
          cityId: receiverCityId,
          address: receiverAddress,
          ...(receiverAddressCode ? { shortAddress: receiverAddressCode } : {}),
        },
        pkg: {
          itemsDescription: normalizedPackages.map((p) => p.description).filter(Boolean).join("، "),
          weightGrams: totalWeightGrams,
        },
        // Multi-piece spec with per-package dims — the backend pricing engine
        // consumes this for volumetric weight; pkg above stays as the
        // aggregate/label summary.
        packages: normalizedPackages,
        quantity: totalPieces,
        paymentMode,
        ...(paymentMode === "COD" ? { codAmountHal: Math.round(Number(codAmount || 0) * 100) } : {}),
        ...(selectedQuote?.carrierCode ? { preferredCarrierCode: selectedQuote.carrierCode } : {}),
        // Per-carrier custom fields (validated above) — actually submitted.
        ...(Object.keys(carrierFieldValues).length > 0
          ? { carrierFields: carrierFieldValues as Record<string, string | number | boolean> }
          : {}),
      };
      const shipment = await shipmentsApi.create(token, payload);
      toast.success(t("createShipmentPage.errors.shipmentCreatedSuccess"));
      setAwbShipment(shipment);
      setAwbOpen(true);
      import("@/lib/api/swrCache").then(({ invalidateSwr }) => {
        if (token) {
          invalidateSwr(`shipments:${token}`);
          invalidateSwr(`shipment-stats:${token}`);
          invalidateSwr(`wallet:${token}`);
          invalidateSwr(`wallet-tx:${token}`);
          invalidateSwr(`notifications:${token}`);
        }
      });
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : t("createShipmentPage.errors.createShipmentFailed")
      );
    } finally {
      setCreating(false);
    }
  };

  const createDisabled =
    creating || !selectedQuote || !legalAcknowledged || invalidPackages ||
    carrierSchemaLoading || !!carrierSchemaError || requiredCarrierFieldsMissing ||
    invalidCarrierFields.length > 0 ||
    (paymentMode === "COD" && Number(codAmount) <= 0);

  const senderCityName = cities.find((c) => c.id === senderCityId)?.[locale === "en" ? "nameEn" : "nameAr"] ?? "";
  const receiverCityName = cities.find((c) => c.id === receiverCityId)?.[locale === "en" ? "nameEn" : "nameAr"] ?? "";

  return (
    <div className="space-y-6">
      <ProfileRestrictionModal open={restrictionOpen} onOpenChange={setRestrictionOpen} />
      <BackButton onClick={() => navigate("shipments")} />
      <PageHeader
        title={t("createShipmentPage.title")}
        description={t("createShipmentPage.description")}
      />

      {/* Restricted-browsing guidance card */}
      <ProfileRestrictionAlert />

      <div ref={wizardTopRef} className="scroll-mt-4 space-y-4 sm:space-y-5">
        {/* ---------- Progress stepper ---------- */}
        <Card>
          <CardContent className="flex items-center gap-3 p-3 sm:gap-5 sm:p-5">
            <WizardStepper
              step={step}
              titles={[
                t("createShipmentPage.wizardStep1Title"),
                t("createShipmentPage.wizardStep2Title"),
                t("createShipmentPage.wizardStep3Title"),
              ]}
              onStepSelect={(s) => goToStep(s)}
            />
            <span
              className="hidden shrink-0 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground sm:inline-flex"
              aria-live="polite"
            >
              {t("createShipmentPage.wizardStepOf", { current: step, total: 3 })}
            </span>
          </CardContent>
        </Card>

        {/* ---------- STEP 1 — Sender ---------- */}
        {step === 1 && (
          <ContactStep
            title={t("createShipmentPage.wizardStep1Title")}
            description={t("createShipmentPage.wizardStep1Desc")}
            icon={<Send className="h-5 w-5" aria-hidden="true" />}
            view={senderView}
            onViewChange={setSenderView}
            contacts={senderContacts}
            hasAnyContacts={contacts.length > 0}
            contactsLoading={contactsLoading}
            search={senderSearch}
            onSearchChange={setSenderSearch}
            selectedContactId={senderContactId}
            onSelectContact={fillSender}
            name={senderName}
            onNameChange={setSenderName}
            phone={senderPhone}
            onPhoneChange={setSenderPhone}
            cityId={senderCityId}
            onCityChange={setSenderCityId}
            address={senderAddress}
            onAddressChange={setSenderAddress}
            addressCode={senderAddressCode}
            onAddressCodeChange={setSenderAddressCode}
            cities={cities}
            flash={senderFlash}
            token={token}
            target="sender"
            onLookupResolved={handleSenderLookup}
          />
        )}

        {/* ---------- STEP 2 — Receiver ---------- */}
        {step === 2 && (
          <ContactStep
            title={t("createShipmentPage.wizardStep2Title")}
            description={t("createShipmentPage.wizardStep2Desc")}
            icon={<UserRound className="h-5 w-5" aria-hidden="true" />}
            view={receiverView}
            onViewChange={setReceiverView}
            contacts={receiverContacts}
            hasAnyContacts={contacts.length > 0}
            contactsLoading={contactsLoading}
            search={receiverSearch}
            onSearchChange={setReceiverSearch}
            selectedContactId={receiverContactId}
            onSelectContact={fillReceiver}
            name={receiverName}
            onNameChange={setReceiverName}
            phone={receiverPhone}
            onPhoneChange={setReceiverPhone}
            cityId={receiverCityId}
            onCityChange={setReceiverCityId}
            address={receiverAddress}
            onAddressChange={setReceiverAddress}
            addressCode={receiverAddressCode}
            onAddressCodeChange={setReceiverAddressCode}
            cities={cities}
            flash={receiverFlash}
            token={token}
            target="receiver"
            onLookupResolved={handleReceiverLookup}
          />
        )}

        {/* ---------- STEP 3 — Package, delivery & payment, quotes ---------- */}
        {step === 3 && (
          <div className="grid grid-cols-1 gap-3 sm:gap-5 lg:grid-cols-3">
            {/* Desktop: the form column scrolls on its own so the pricing
                panel + create button stay visible next to it at all times. */}
            <div className="scrollbar-thin space-y-3 sm:space-y-5 lg:col-span-2 lg:max-h-[calc(100dvh-21rem)] lg:overflow-y-auto lg:pe-1">
              {/* Packages — size chips + quantity steppers */}
              <Card>
                <CardHeader className="flex flex-row items-center justify-between px-3 pb-2 pt-3 sm:px-6 sm:pb-3 sm:pt-6">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Package className="h-4 w-4 text-primary" aria-hidden="true" />
                    {t("createShipmentPage.packagesSectionTitle")}
                  </CardTitle>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="gap-1.5"
                    onClick={addPackage}
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    {t("createShipmentPage.addPackageBtn")}
                  </Button>
                </CardHeader>
                <CardContent className="space-y-3 px-3 pb-4 sm:px-6 sm:pb-6 sm:pt-0">
                  {packages.map((p, i) => (
                    <PackageEditor
                      key={i}
                      pkg={p}
                      index={i}
                      expanded={expandedPackageIndex === i}
                      canRemove={packages.length > 1}
                      onToggle={() =>
                        setExpandedPackageIndex((current) => (current === i ? null : i))
                      }
                      onRemove={() => removePackage(i)}
                      onUpdate={(patch) => updatePackage(i, patch)}
                    />
                  ))}
                  <div className="grid grid-cols-2 gap-2 rounded-xl border border-border bg-muted/30 p-3 text-sm sm:grid-cols-4">
                    <WeightSummary label={t("createShipmentPage.piecesCountSummary")} value={t("createShipmentPage.piecesUnit", { count: totalPieces })} />
                    <WeightSummary label={t("createShipmentPage.actualWeightSummary")} value={`${(totalWeightGrams / 1000).toFixed(2)} ${t("common.kg")}`} />
                    <WeightSummary label={t("createShipmentPage.volumetricWeightSummary")} value={`${(totalVolumetricWeightGrams / 1000).toFixed(2)} ${t("common.kg")}`} />
                    <WeightSummary label={t("createShipmentPage.chargeableWeightSummary")} value={`${(estimatedChargeableWeightGrams / 1000).toFixed(2)} ${t("common.kg")}`} />
                  </div>
                  <p className="text-[11px] text-muted-foreground">
                    {t("createShipmentPage.volumetricDisclaimer")}
                  </p>
                </CardContent>
              </Card>

              {/* Payment mode + COD amount + legal acknowledgement */}
              <Card>
                <CardHeader className="px-3 pb-2 pt-3 sm:px-6 sm:pb-3 sm:pt-6">
                  <CardTitle className="text-base">
                    {t("createShipmentPage.paymentAndDeliveryTitle")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3 p-3 sm:space-y-4 sm:p-6">
                  <RadioGroup
                    value={paymentMode}
                    onValueChange={(v) => setPaymentMode(v as PaymentMode)}
                    className="grid grid-cols-2 gap-3"
                  >
                    <label
                      htmlFor="prepaid"
                      className={`flex items-start gap-3 rounded-xl border-2 p-3 cursor-pointer transition-all ${
                        paymentMode === "PREPAID"
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-primary/30"
                      }`}
                    >
                      <RadioGroupItem
                        value="PREPAID"
                        id="prepaid"
                        className="mt-1"
                      />
                      <div>
                        <p className="text-sm font-semibold">{t("createShipmentPage.prepaidTitle")}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {t("createShipmentPage.prepaidDesc")}
                        </p>
                      </div>
                    </label>
                    <label
                      htmlFor="cod"
                      className={`flex items-start gap-3 rounded-xl border-2 p-3 cursor-pointer transition-all ${
                        paymentMode === "COD"
                          ? "border-primary bg-primary/5"
                          : "border-border hover:border-primary/30"
                      }`}
                    >
                      <RadioGroupItem value="COD" id="cod" className="mt-1" />
                      <div>
                        <p className="text-sm font-semibold">{t("createShipmentPage.codTitle")}</p>
                        <p className="text-[11px] text-muted-foreground">
                          {t("createShipmentPage.codDesc")}
                        </p>
                      </div>
                    </label>
                  </RadioGroup>
                  {paymentMode === "COD" && (
                    <div className="space-y-2">
                      <Label htmlFor="cod-amount">
                        {t("createShipmentPage.codAmountLabel")}
                      </Label>
                      <Input
                        id="cod-amount"
                        type="number"
                        inputMode="decimal"
                        min="0"
                        step="0.01"
                        value={codAmount}
                        onChange={(e) => setCodAmount(e.target.value)}
                        placeholder="100.00"
                        dir="ltr"
                        className="h-11"
                      />
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="text-[11px] text-muted-foreground">
                          {t("createShipmentPage.quickAmountsLabel")}:
                        </span>
                        {COD_QUICK_AMOUNTS.map((amount) => (
                          <button
                            key={amount}
                            type="button"
                            onClick={() => setCodAmount(String(amount))}
                            className={cn(
                              "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                              Number(codAmount) === amount
                                ? "border-[var(--brand)] bg-[var(--brand)]/10 text-[var(--brand)]"
                                : "border-border text-muted-foreground hover:border-[var(--brand)]/40"
                            )}
                            dir="ltr"
                          >
                            {amount}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                  <div className="flex items-start gap-3 rounded-xl border border-border bg-muted/30 p-3">
                    <Checkbox
                      id="legal-acknowledgement"
                      checked={legalAcknowledged}
                      onCheckedChange={(checked) => setLegalAcknowledged(checked === true)}
                      className="mt-0.5"
                    />
                    <label htmlFor="legal-acknowledgement" className="text-xs leading-6 text-muted-foreground cursor-pointer">
                      {t("createShipmentPage.legalAcknowledgement")}
                    </label>
                  </div>
                </CardContent>
              </Card>
            </div>

            {/* Right (desktop): quote comparison + create */}
            <div className="space-y-4 lg:col-span-1">
              <Card>
                <CardHeader className="px-3 pb-2 pt-3 sm:px-6 sm:pb-3 sm:pt-6">
                  <CardTitle className="flex items-center gap-2 text-base">
                    <Calculator className="h-4 w-4 text-primary" aria-hidden="true" />
                    {t("createShipmentPage.pricingCardTitle")}
                  </CardTitle>
                </CardHeader>
                <CardContent className="space-y-3">
                  {/* Compact route summary */}
                  <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 rounded-xl bg-muted/50 px-3 py-2 text-xs">
                    <span className="flex min-w-0 items-center gap-1.5 font-medium text-foreground">
                      <MapPin className="h-3.5 w-3.5 shrink-0 text-[var(--brand)]" aria-hidden="true" />
                      <span className="truncate">{senderCityName || "—"}</span>
                      <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground rtl-flip" aria-hidden="true" />
                      <span className="truncate">{receiverCityName || "—"}</span>
                    </span>
                    <span className="text-muted-foreground">
                      {t("createShipmentPage.piecesUnit", { count: totalPieces })} ·{" "}
                      {(estimatedChargeableWeightGrams / 1000).toFixed(2)} {t("common.kg")}
                    </span>
                  </div>

                  <Button
                    type="button"
                    className="h-11 w-full gap-2"
                    onClick={handleQuote}
                    disabled={quoting}
                  >
                    {quoting ? (
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    ) : (
                      <Calculator className="h-4 w-4" aria-hidden="true" />
                    )}
                    {t("createShipmentPage.getQuotesBtn")}
                  </Button>

                  {quotes.length > 0 ? (
                    <div className="space-y-2 pt-2">
                      {quotes.map((q, i) => {
                        const selected =
                          selectedQuote?.carrierCode === q.carrierCode &&
                          selectedQuote?.totalHal === q.totalHal;
                        return (
                          <button
                            key={i}
                            type="button"
                            onClick={() => setSelectedQuote(q)}
                            aria-pressed={selected}
                            className={`w-full text-start rounded-xl border-2 p-3 transition-all ${
                              selected
                                ? "border-[var(--brand)] bg-[var(--brand)]/5"
                                : "border-border hover:border-[var(--brand)]/40"
                            }`}
                          >
                            <div className="flex items-center justify-between gap-2 min-w-0">
                              <span className="text-sm font-semibold min-w-0 truncate">
                                {locale === "en"
                                  ? q.carrierNameEn ?? q.carrierName ?? q.carrierNameAr ?? t("dashboard.quoteWidget.carrierFallback")
                                  : q.carrierNameAr ?? q.carrierName ?? t("dashboard.quoteWidget.carrierFallback")}
                              </span>
                              <span
                                className="text-base font-bold text-[var(--brand)] shrink-0"
                                dir="ltr"
                              >
                                {q.totalHal
                                  ? formatSAR(halToSar(q.totalHal))
                                  : t("common.none")}
                              </span>
                            </div>
                            <div className="flex items-center justify-between mt-1">
                              <span className="text-[11px] text-muted-foreground">
                                {q.serviceCode ?? t("dashboard.quoteWidget.standardService")}
                              </span>
                              {q.etaTextAr && (
                                <span className="text-[11px] text-muted-foreground">
                                  {q.etaTextAr}
                                </span>
                              )}
                            </div>
                            {(q.weightBreakdown?.chargeableGrams ?? q.chargeableGrams) != null && (
                              <p className="mt-2 text-[11px] text-muted-foreground">
                                {t("createShipmentPage.chargeableWeightAtQuote", {
                                  weight: (
                                    Number(q.weightBreakdown?.chargeableGrams ?? q.chargeableGrams) / 1000
                                  ).toFixed(2),
                                })}
                              </p>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ) : (
                    <p className="py-2 text-center text-xs text-muted-foreground">
                      {t("createShipmentPage.clickPricingHint")}
                    </p>
                  )}

                  {selectedQuote && (
                    <div className="border-t border-border pt-3 space-y-3">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold">{t("createShipmentPage.additionalCarrierFieldsTitle")}</p>
                        {carrierSchemaLoading ? <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" /> : carrierSchemaError ? <Badge variant="destructive">{t("createShipmentPage.failedToLoadBadge")}</Badge> : <Badge variant="outline">{t("createShipmentPage.fieldsCountBadge", { count: carrierSchema?.customFields.length ?? 0 })}</Badge>}
                      </div>
                      {carrierSchemaLoading ? <p className="text-xs text-muted-foreground">{t("createShipmentPage.loadingCarrierRequirements")}</p> : carrierSchemaError ? (
                        <p className="rounded-lg bg-destructive/10 p-2 text-xs leading-5 text-destructive">{t("createShipmentPage.carrierCapabilitiesEndpointError")}</p>
                      ) : carrierSchema?.customFields.length ? carrierSchema.customFields.map((field) => (
                        <div key={field.key} className="space-y-1.5">
                          <Label className="text-xs">{locale === "en" ? field.labelEn || field.labelAr : field.labelAr}{field.required ? " *" : ""}</Label>
                          {field.type === "SELECT" ? (
                            <select value={String(carrierFieldValues[field.key] ?? "")} onChange={(event) => updateCarrierField(field.key, event.target.value)} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">
                              <option value="">{t("createShipmentPage.selectValuePlaceholder")}</option>
                              {(field.options ?? []).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                            </select>
                          ) : field.type === "BOOLEAN" ? (
                            <label className="flex items-center gap-2 rounded-md border border-input p-2 text-xs"><Checkbox checked={carrierFieldValues[field.key] === true} onCheckedChange={(checked) => updateCarrierField(field.key, checked === true)} /> {t("common.yes")}</label>
                          ) : (
                            <Input type={field.type === "NUMBER" ? "number" : field.type === "DATE" ? "date" : "text"} min={field.min} max={field.max} pattern={field.pattern} required={field.required} placeholder={field.placeholder ?? t("createShipmentPage.enterValuePlaceholder")} value={String(carrierFieldValues[field.key] ?? "")} onChange={(event) => updateCarrierField(field.key, field.type === "NUMBER" ? (event.target.value === "" ? "" : Number(event.target.value)) : event.target.value)} />
                          )}
                          {field.helpTextAr && <p className="text-[10px] text-muted-foreground">{field.helpTextAr}</p>}
                        </div>
                      )) : <p className="text-xs text-muted-foreground">{t("createShipmentPage.noAdditionalFieldsRequired")}</p>}
                      {invalidCarrierFields.length > 0 && <p role="alert" className="rounded-lg bg-destructive/10 p-2 text-xs text-destructive">{t("createShipmentPage.checkFollowingValuesError", { fields: invalidCarrierFields.map((field) => locale === "en" ? field.labelEn || field.labelAr : field.labelAr).join(", ") })}</p>}
                      {requiredCarrierFieldsMissing && <p className="text-xs text-amber-700">{t("createShipmentPage.completeRequiredFieldsHint")}</p>}
                    </div>
                  )}
                </CardContent>
              </Card>

              {/* Desktop back + create */}
              <div className="hidden flex-col gap-3 lg:flex">
                <Button
                  type="button"
                  variant="outline"
                  className="h-11 gap-1.5"
                  onClick={handleBack}
                >
                  <ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" />
                  {t("createShipmentPage.wizardBackBtn")}
                </Button>
                <Button
                  size="lg"
                  className="h-12 gap-2 text-base font-semibold"
                  onClick={handleCreate}
                  disabled={createDisabled}
                >
                  {creating ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                  )}
                  {t("createShipmentPage.wizardCreateBtn")}
                </Button>
              </div>
            </div>
          </div>
        )}

        {/* ---------- Desktop in-flow actions (steps 1–2; step 3 uses the side panel) ---------- */}
        {step < 3 && (
          <div className="hidden items-center justify-end gap-3 lg:flex">
            {step > 1 && (
              <Button
                type="button"
                variant="outline"
                className="h-11 gap-1.5"
                onClick={handleBack}
              >
                <ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" />
                {t("createShipmentPage.wizardBackBtn")}
              </Button>
            )}
            <Button
              type="button"
              className="h-11 min-w-48 gap-1.5"
              onClick={handleNext}
            >
              {t("createShipmentPage.wizardNextBtn")}
              <ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" />
            </Button>
          </div>
        )}

        {/* Spacer so the fixed mobile bar never covers the last controls */}
        <div aria-hidden="true" className="h-28 shrink-0 lg:hidden" />
      </div>

      {/* ---------- Mobile fixed action bar (floats above the bottom nav) ---------- */}
      <div className="pointer-events-none fixed inset-x-0 bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 lg:hidden">
        <div className="mx-auto flex w-full max-w-7xl px-4">
          <div className="pointer-events-auto flex w-full items-center gap-2 rounded-2xl border border-border bg-card/90 p-2 shadow-lg backdrop-blur">
            {step > 1 && (
              <Button
                type="button"
                variant="outline"
                size="lg"
                className="h-12 flex-1 gap-1.5"
                onClick={handleBack}
              >
                <ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" />
                {t("createShipmentPage.wizardBackBtn")}
              </Button>
            )}
            {step < 3 ? (
              <Button
                type="button"
                size="lg"
                className="h-12 flex-1 gap-1.5 text-base font-semibold"
                onClick={handleNext}
              >
                {t("createShipmentPage.wizardNextBtn")}
                <ArrowRight className="h-4 w-4 rtl-flip" aria-hidden="true" />
              </Button>
            ) : (
              <Button
                type="button"
                size="lg"
                className="h-12 flex-1 gap-2 text-base font-semibold"
                onClick={handleCreate}
                disabled={createDisabled}
              >
                {creating ? (
                  <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                )}
                {t("createShipmentPage.wizardCreateBtn")}
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* AWB waybill modal — opens after successful shipment creation */}
      <AwbWaybillModal
        open={awbOpen}
        onOpenChange={(v) => {
          setAwbOpen(v);
          if (!v) {
            if (awbShipment) {
              navigate("shipment-details", { id: awbShipment.id });
            }
          }
        }}
        shipment={awbShipment}
      />
    </div>
  );
}

function WeightSummary({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-[11px] text-muted-foreground">{label}</p>
      <p className="font-semibold text-foreground" dir="auto">{value}</p>
    </div>
  );
}
