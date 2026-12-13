"use client";

import type { UserProfile } from "@/types/api";

/**
 * Restricted-browsing & profile-completion helpers.
 *
 * A user is "restricted" (cannot create/issue shipments) until their account
 * is verified. Verification means:
 *
 *   - everyone: full name + national id/residence (10 digits starting with 1
 *     or 2) + city + address (national short code OR detailed address)
 *   - merchants additionally: store name + commercial register / freelance
 *     document (4–20 digits)
 *
 * The restriction can be raised two ways:
 *   1. The user explicitly skips the profile step at registration → flag set,
 *      lifted only when they complete the fields in the Profile page.
 *   2. The profile is missing required fields → computed from the user object.
 *
 * The flag is persisted in localStorage so it survives reloads and is also
 * reflected via isProfileComplete() on the auth store user object.
 */

const STORAGE_KEY = "masar-x-profile-incomplete";

/** True when the user explicitly skipped profile completion. */
export function isProfileIncompleteFlag(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(STORAGE_KEY) === "true";
  } catch {
    return false;
  }
}

/** Persist the incomplete flag. */
export function setProfileIncompleteFlag(incomplete: boolean): void {
  if (typeof window === "undefined") return;
  try {
    if (incomplete) {
      window.localStorage.setItem(STORAGE_KEY, "true");
    } else {
      window.localStorage.removeItem(STORAGE_KEY);
    }
  } catch {
    // ignore storage errors (private mode, etc.)
  }
}

/** Saudi national id / iqama: 10 digits, first digit 1 (citizen) or 2 (resident). */
export function isValidNationalId(value?: string): boolean {
  if (!value) return false;
  const d = value.replace(/\D/g, "");
  return d.length === 10 && (d.startsWith("1") || d.startsWith("2"));
}

function isMerchantAccount(user: UserProfile | null | undefined): boolean {
  const accountTypeLower = String(user?.accountType ?? "").toLowerCase();
  return accountTypeLower === "merchant" || accountTypeLower === "business";
}

/**
 * The specific fields still missing for verification, keyed for i18n. Returned
 * in a stable order so the banner and the restriction modal list the same
 * gaps the user actually has.
 */
export type MissingField =
  | "fullName"
  | "nationalId"
  | "city"
  | "address"
  | "storeName"
  | "crNumber";

export function getMissingProfileFields(
  user: UserProfile | null | undefined
): MissingField[] {
  if (!user) return ["fullName", "nationalId", "city", "address"];
  const missing: MissingField[] = [];

  if ((user.name ?? user.fullName ?? "").trim().length < 2) missing.push("fullName");

  const natId = user.nationalId ?? user.nationalIdOrIqama;
  if (!isValidNationalId(natId)) missing.push("nationalId");

  const hasCity = Boolean(
    (user.city && user.city.trim()) || user.cityId || user.store?.city || user.store?.cityId
  );
  if (!hasCity) missing.push("city");

  const hasAddress = Boolean(
    (user.address && user.address.trim()) ||
      (user.shortCode && user.shortCode.trim()) ||
      (user.nationalShortCode && user.nationalShortCode.trim()) ||
      (user.store?.address && user.store.address.trim()) ||
      (user.store?.addressText && user.store.addressText.trim()) ||
      (user.store?.nationalShortCode && user.store.nationalShortCode.trim())
  );
  if (!hasAddress) missing.push("address");

  if (isMerchantAccount(user)) {
    if ((user.store?.name ?? user.store?.storeName ?? "").trim().length < 2) {
      missing.push("storeName");
    }
    const cr = user.store?.crNumber ?? user.store?.commercialRegister;
    const crDigits = (cr ?? "").replace(/\D/g, "");
    if (crDigits.length < 4 || crDigits.length > 20) {
      missing.push("crNumber");
    }
  }

  return missing;
}

/**
 * Whether the given user profile is verified and complete enough to create
 * shipments: no required field missing.
 */
export function isProfileComplete(user: UserProfile | null | undefined): boolean {
  return getMissingProfileFields(user).length === 0;
}

/**
 * Combined restriction check: the user is restricted if EITHER the explicit
 * skip flag is set OR their profile is missing required verification fields.
 */
export function isProfileRestricted(user: UserProfile | null | undefined): boolean {
  if (isProfileIncompleteFlag()) return true;
  return !isProfileComplete(user);
}

/** Clear the restriction after the profile is completed in ProfilePage. */
export function clearProfileRestriction(): void {
  setProfileIncompleteFlag(false);
}
