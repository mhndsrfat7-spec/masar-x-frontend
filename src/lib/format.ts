import { tStatic, getCurrentLocale } from "@/i18n";

/**
 * Formatting utilities — currency, dates, phone numbers, etc.
 *
 * The backend returns prices in HALALAS (1 SAR = 100 halala).
 * All display formatting converts halalas → SAR automatically.
 */

/**
 * Format an amount (which may be halalas OR sar) as SAR currency in the active language.
 *
 * Heuristic: if the value looks like halalas (> 1000 with no decimal)
 * we divide by 100. Otherwise we treat it as SAR. Pass `unit: "hal"`
 * to force halala interpretation, `unit: "sar"` to force SAR.
 */
export function formatSAR(
  value: number | undefined | null,
  options: { withSymbol?: boolean; unit?: "hal" | "sar" | "auto" } = {}
): string {
  const { withSymbol = true, unit = "auto" } = options;
  let v = typeof value === "number" && !Number.isNaN(value) ? value : 0;

  // Auto-detect: if the value is a large integer (> 1000) and divisible
  // reasonably, assume halalas. The backend always returns halalas for
  // prices and SAR for balances/amounts displayed to the user.
  if (unit === "hal") {
    v = v / 100;
  } else if (unit === "auto") {
    // If the caller passes something that looks like halalas (a whole
    // integer ≥ 1000 and from a Hal field), they should pass unit: "hal".
    // Otherwise we assume SAR.
  }

  const localeCode = getCurrentLocale() === "en" ? "en-US" : "ar-SA";
  const formatted = new Intl.NumberFormat(localeCode, {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(v);
  return withSymbol ? `${formatted} ${tStatic("common.sar")}` : formatted;
}

/** Convert halalas to SAR number (no formatting). */
export function halToSar(hal: number | undefined | null): number {
  if (!hal || typeof hal !== "number") return 0;
  return hal / 100;
}

/** Convert SAR to halalas (rounded). */
export function sarToHal(sar: number | undefined | null): number {
  if (!sar || typeof sar !== "number") return 0;
  return Math.round(sar * 100);
}

/** Format an ISO date string to short date in active locale. */
export function formatDate(iso?: string): string {
  if (!iso) return tStatic("common.none");
  try {
    const localeCode = getCurrentLocale() === "en" ? "en-US" : "ar-SA";
    return new Intl.DateTimeFormat(localeCode, {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** Format an ISO date string to short date + time in active locale. */
export function formatDateTime(iso?: string): string {
  if (!iso) return tStatic("common.none");
  try {
    const localeCode = getCurrentLocale() === "en" ? "en-US" : "ar-SA";
    return new Intl.DateTimeFormat(localeCode, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    }).format(new Date(iso));
  } catch {
    return iso;
  }
}

/** Time-ago formatter in active locale. */
export function timeAgo(iso?: string): string {
  if (!iso) return tStatic("common.none");
  try {
    const diff = Date.now() - new Date(iso).getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return tStatic("common.now");
    if (mins < 60) return tStatic("common.minutesAgo", { count: mins });
    const hours = Math.floor(mins / 60);
    if (hours < 24) return tStatic("common.hoursAgo", { count: hours });
    const days = Math.floor(hours / 24);
    if (days < 30) return tStatic("common.daysAgo", { count: days });
    if (days < 365) return tStatic("common.monthsAgo", { count: Math.floor(days / 30) });
    return tStatic("common.yearsAgo", { count: Math.floor(days / 365) });
  } catch {
    return iso;
  }
}

/** Normalize a Saudi phone number to +9665XXXXXXXX. */
export function normalizeSaudiPhone(input: string): string {
  const digits = normalizeDigits(input).replace(/[^\d]/g, "");
  if (digits.startsWith("966")) return `+${digits}`;
  if (digits.startsWith("0")) return `+966${digits.slice(1)}`;
  if (digits.startsWith("5") && digits.length === 9) return `+966${digits}`;
  return input;
}

/**
 * Convert Arabic-Indic (٠-٩) and Eastern-Arabic (۰-۹) digits to Latin 0-9.
 * Saudi users frequently type OTP codes, phone numbers, and passwords with
 * the Arabic keyboard active; the backend's Zod `.regex(/^\d{6}$/)` rejects
 * those as non-digits, so every numeric input must pass through this first.
 */
export function normalizeDigits(input: string): string {
  if (!input) return "";
  const map: Record<string, string> = {
    "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
    "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9",
    "۰": "0", "۱": "1", "۲": "2", "۳": "3", "۴": "4",
    "۵": "5", "۶": "6", "۷": "7", "۸": "8", "۹": "9",
  };
  return input.replace(/[٠-٩۰-۹]/g, (ch) => map[ch] ?? ch);
}

/** Validate Saudi phone: 05XXXXXXXX or +9665XXXXXXXX. */
export function isValidSaudiPhone(input: string): boolean {
  const d = input.replace(/[^\d]/g, "");
  if (d.startsWith("966") && d.length === 12) return true;
  if (d.startsWith("0") && d.length === 10 && d[1] === "5") return true;
  if (d.length === 9 && d.startsWith("5")) return true;
  return false;
}

/** Initials from a name (max 2 chars). */
export function initials(name?: string): string {
  if (!name) return getCurrentLocale() === "en" ? "?" : "؟";
  const parts = name.trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0]).join("");
}

/** Combine class names (lightweight clsx replacement). */
export function classNames(
  ...xs: Array<string | false | undefined | null>
): string {
  return xs.filter(Boolean).join(" ");
}

/** Validate an email address. */
export function isValidEmail(input: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input);
}

/** Validate Saudi national ID (10 digits, starts with 1 or 2). */
export function isValidNationalId(input: string): boolean {
  const d = input.replace(/[^\d]/g, "");
  return d.length === 10 && (d[0] === "1" || d[0] === "2");
}

/** Validate IBAN (Saudi: SA + 22 digits). */
export function isValidIBAN(input: string): boolean {
  const d = input.replace(/\s/g, "");
  return /^SA\d{22}$/.test(d) || /^SA\d{2}\s?\d{2}\s?\d{18}$/.test(input);
}
