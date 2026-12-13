import { apiClient } from "./client";
import { Endpoints } from "./endpoints";
import { mockApi } from "./mock/client";
import { readSwr } from "./swrCache";
import type {
  AccountType,
  AuthSession,
  Carrier,
  CarrierCapabilityResponse,
  CreateWeightDisputeRequest,
  CreateShipmentRequest,
  IntegrationEvent,
  IntegrationEventDetails,
  IntegrationEventListResponse,
  IntegrationsOverview,
  ShortCodeLookupResult,
  WeightDispute,
  WeightDisputeListResponse,
  WhatsAppConnectResponse,
  City,
  Customer,
  Invoice,
  NotificationItem,
  NotificationsListResponse,
  VapidPublicKeyResponse,
  PushStatusResponse,
  PushSubscribeResponse,
  PushUnsubscribeResponse,
  PaymentMode,
  PasswordActionResponse,
  PasswordChangeRequest,
  PasswordLoginRequest,
  PasswordRecoveryRequest,
  PasswordResetRequest,
  QuoteRequest,
  QuoteResponse,
  QuoteResult,
  BankTransferTopupRequest,
  MoyasarTopupRequest,
  TopupIntentRequest,
  TopupIntentResult,
  VerifyTopupResult,
  Shipment,
  ShipmentListResponse,
  ShipmentStats,
  StoreInfo,
  TopupResult,
  TrackingResult,
  UserProfile,
  Wallet,
  WalletTransaction,
  WalletTransactionPage,
} from "@/types/api";

const withToken = (token?: string | null) => ({ token: token ?? undefined });

/**
 * Resolve a cityId from the public cities cache by matching either an id,
 * Arabic name, English name, or city code. Returns undefined when nothing
 * matches (e.g. the cities list has not been fetched yet) — callers decide
 * whether to omit cityId from the payload in that case.
 */
function resolveCityId(cityRef?: string): string | undefined {
  if (!cityRef) return undefined;
  const cached = readSwr<City[]>("public:cities") ?? [];
  if (!cached.length) return undefined;
  const trimmed = cityRef.trim();
  if (!trimmed) return undefined;
  const match = cached.find(
    (c) =>
      c.id === trimmed ||
      c.nameAr?.trim() === trimmed ||
      c.nameEn?.trim().toLowerCase() === trimmed.toLowerCase() ||
      c.code?.trim().toLowerCase() === trimmed.toLowerCase()
  );
  return match?.id;
}

/**
 * Unwrap the backend's auth envelope into a flat UserProfile.
 *
 * The backend returns several shapes depending on the endpoint:
 *   - OTP verify / login:  { accessToken, refreshToken, user: AuthMeResponse, isNewUser }
 *                          where AuthMeResponse = { user, store, wallet, isNewUser, completion }
 *   - GET/PATCH /auth/me:  AuthMeResponse (the nested envelope itself) OR a flat user
 *   - legacy flat user:    { id, name, phone, ... } with no nesting
 *
 * Older builds assumed a flat user, so `user.store` and `user.nationalIdOrIqama`
 * were silently dropped on PATCH → /auth/me round-trips, which is why the
 * profile page kept losing the city/address/national-id fields. This normalizer
 * is defensive: it peels every nesting level and merges `store` + every field
 * alias into one stable UserProfile the UI can rely on.
 */
export function normalizeUserProfile(raw: any): UserProfile {
  if (!raw || typeof raw !== "object") return {} as UserProfile;

  // OTP verify / login wraps the real profile under `user`; auth/me may also
  // wrap it once. Detect a double-nested envelope `{ user: { user, store } }`
  // and peel exactly one level so we never read the wrong layer.
  const envelope =
    raw.user && typeof raw.user === "object" && ("user" in raw.user || "store" in raw.user)
      ? raw.user
      : raw;
  const u =
    envelope.user && typeof envelope.user === "object" ? envelope.user : envelope;
  const rawStore = (envelope.store ?? u.store ?? raw.store ?? null) as
    | Record<string, any>
    | null;

  const store: StoreInfo | undefined = rawStore
    ? {
        ...rawStore,
        id: rawStore.id,
        name: rawStore.name ?? rawStore.storeName ?? "",
        storeName: rawStore.storeName ?? rawStore.name ?? "",
        phone: rawStore.phone ?? rawStore.whatsappNumber ?? u.phone ?? "",
        whatsappNumber: rawStore.whatsappNumber ?? rawStore.phone ?? u.phone ?? "",
        cityId: rawStore.cityId ?? undefined,
        city: rawStore.city ?? rawStore.cityNameAr ?? rawStore.district ?? "",
        cityNameAr: rawStore.cityNameAr ?? rawStore.city ?? "",
        district: rawStore.district ?? "",
        address: rawStore.address ?? rawStore.addressText ?? "",
        addressText: rawStore.addressText ?? rawStore.address ?? "",
        shortCode: rawStore.shortCode ?? rawStore.nationalShortCode ?? "",
        nationalShortCode: rawStore.nationalShortCode ?? rawStore.shortCode ?? "",
        vatNumber: rawStore.vatNumber ?? "",
        commercialRegister: rawStore.commercialRegister ?? rawStore.crNumber ?? "",
        crNumber: rawStore.crNumber ?? rawStore.commercialRegister ?? "",
      }
    : undefined;

  const nameVal = u.name ?? u.fullName ?? "";
  const natId = u.nationalId ?? u.nationalIdOrIqama ?? "";

  const walletRaw = (envelope.wallet ?? raw.wallet ?? u.wallet ?? null) as
    | Record<string, any>
    | null;

  return {
    ...u,
    id: u.id,
    name: nameVal,
    fullName: u.fullName ?? nameVal,
    phone: u.phone ?? raw.phone ?? "",
    email: u.email ?? "",
    status: u.status ?? "ACTIVE",
    accountType: u.accountType ?? raw.accountType ?? "MERCHANT",
    role: u.role,
    nationalId: natId,
    nationalIdOrIqama: natId,
    iban: u.iban ?? "",
    bankName: u.bankName ?? "",
    bankHolder: u.bankHolder ?? u.bankAccountHolder ?? "",
    bankAccountHolder: u.bankAccountHolder ?? u.bankHolder ?? "",
    cityId: u.cityId ?? store?.cityId ?? undefined,
    city: u.city ?? store?.city ?? store?.cityNameAr ?? "",
    address: u.address ?? store?.address ?? store?.addressText ?? "",
    shortCode: u.shortCode ?? store?.shortCode ?? store?.nationalShortCode ?? "",
    nationalShortCode:
      u.nationalShortCode ?? store?.nationalShortCode ?? store?.shortCode ?? "",
    preferredPaymentMode: u.preferredPaymentMode ?? u.paymentMode,
    avatarUrl: u.avatarUrl ?? u.avatar,
    locale: u.locale,
    isNewUser: raw.isNewUser ?? envelope.isNewUser ?? u.isNewUser,
    completion: envelope.completion ?? raw.completion ?? u.completion,
    wallet: walletRaw
      ? {
          balanceHal: walletRaw.balanceHal ?? walletRaw.balance,
          currency: walletRaw.currency ?? "SAR",
        }
      : undefined,
    store,
  };
}

/**
 * Build the PATCH /auth/me payload from a UI patch, keeping ONLY the fields
 * the backend's UpdateProfileSchema accepts (name, fullName, email,
 * nationalId, nationalIdOrIqama, iban, bankName, bankAccountHolder,
 * preferredPaymentMode, avatarUrl). Empty strings are dropped — Zod rejects
 * empty strings on optional string fields, so sending "" would 400 the whole
 * PATCH and lose every other field the user just edited.
 *
 * Address / city fields are deliberately NOT sent here: they live on the
 * store record, so `authApi.updateMe` forwards them to PATCH /stores/me
 * (see the parallel save in updateMe).
 */
function toUpdateMePayload(patch: Partial<UserProfile>): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  const set = (key: string, value: unknown) => {
    if (value === undefined) return;
    if (typeof value === "string" && value.trim() === "") return;
    out[key] = value;
  };
  set("name", patch.name);
  set("fullName", patch.fullName);
  set("email", patch.email);
  set("nationalId", patch.nationalId);
  set("nationalIdOrIqama", patch.nationalIdOrIqama);
  set("iban", patch.iban);
  set("bankName", patch.bankName);
  set("bankAccountHolder", patch.bankAccountHolder ?? patch.bankHolder);
  set("preferredPaymentMode", patch.preferredPaymentMode);
  set("avatarUrl", patch.avatarUrl);
  return out;
}

/**
 * Whether a UI patch touches any address/city field that must be persisted on
 * the store record (PATCH /stores/me) rather than on the user record.
 */
function hasStoreAddressFields(patch: Partial<UserProfile>): boolean {
  return Boolean(
    patch.city || patch.cityId || patch.address || patch.shortCode || patch.nationalShortCode
  );
}

/** Build the PATCH /stores/me payload for the address fields in a user patch. */
function toStoreAddressPayload(
  patch: Partial<UserProfile>
): Record<string, unknown> | null {
  if (!hasStoreAddressFields(patch)) return null;
  const out: Record<string, unknown> = {};
  // Resolve cityId from a city name when the caller passed text, not an id.
  const cityId = patch.cityId ?? resolveCityId(patch.city);
  if (cityId) out.cityId = cityId;
  if (patch.city) out.district = patch.city;
  if (patch.address) out.addressText = patch.address;
  const shortCode = patch.shortCode ?? patch.nationalShortCode;
  if (shortCode) out.nationalShortCode = shortCode;
  return out;
}

/**
 * Rewrite a backend-relative URL (e.g. "/api/v1/uploads/store?...", or
 * "/api/v1/invoices/123/print?sig=...") so it is served through the local
 * Next.js proxy. This avoids 404s when the frontend and backend live on
 * different hosts/ports and keeps the backend URL hidden from the browser.
 *
 * Absolute https:// URLs are returned untouched (used for external providers
 * like Moyasar redirect URLs). The "https required" guard happens at the
 * call site that consumes the absolute URL.
 */
export function proxifyBackendUrl(url: string | undefined | null): string | null {
  if (!url || typeof url !== "string") return null;
  const trimmed = url.trim();
  if (!trimmed || trimmed === "#") return null;
  // Already absolute http(s) → leave as-is.
  if (/^https?:\/\//i.test(trimmed)) return trimmed;
  // Protocol-relative (//host/...) → leave as-is, browsers resolve it.
  if (trimmed.startsWith("//")) return trimmed;
  // Strip any leading slash so we always end up with exactly one.
  const path = trimmed.replace(/^\/+/, "");
  return `/api/proxy/${path}`;
}

/**
 * Mode selector — controls whether the UI talks to the real backend
 * or to the local mock fixtures.
 *
 *  - "real"  → calls go to the actual backend (default)
 *  - "demo"  → all data comes from src/lib/api/mock/data.ts
 */
export type ApiMode = "real" | "demo";

export function getApiMode(): ApiMode {
  if (typeof process !== "undefined") {
    const v = process.env.NEXT_PUBLIC_API_MODE;
    if (v === "demo" || v === "real") return v;
  }
  return "real";
}

export function isDemoMode(): boolean {
  return getApiMode() === "demo";
}

/** ===== AUTH =====
 * OTP endpoints already exist. Password login / recovery / change are new
 * backend contracts documented in BACKEND_HANDOFF_AR.md. The UI falls back
 * to the established OTP flow only when password login is not deployed.
 */

export const authApi = {
  login: (payload: PasswordLoginRequest) =>
    isDemoMode()
      ? mockApi.auth.login(payload)
      : apiClient.post<AuthSession>(Endpoints.auth.passwordLogin, payload),

  forgotPassword: (payload: PasswordRecoveryRequest) =>
    isDemoMode()
      ? mockApi.auth.forgotPassword(payload)
      : apiClient.post<PasswordActionResponse>(Endpoints.auth.forgotPassword, payload),

  resetPassword: (payload: PasswordResetRequest) =>
    isDemoMode()
      ? mockApi.auth.resetPassword(payload)
      : apiClient.post<PasswordActionResponse>(Endpoints.auth.resetPassword, payload),

  changePassword: (token: string, payload: PasswordChangeRequest) =>
    isDemoMode()
      ? mockApi.auth.changePassword(payload)
      : apiClient.post<PasswordActionResponse>(Endpoints.auth.changePassword, payload, withToken(token)),

  requestOtp: (phone: string, accountType: AccountType = "MERCHANT") =>
    isDemoMode()
      ? mockApi.auth.requestOtp(phone, accountType)
      : apiClient.post<{ ok?: boolean; message?: string; expiresInSec?: number }>(
          Endpoints.auth.otpRequest,
          { phone, accountType }
        ),

  verifyOtp: (phone: string, code: string, accountType: AccountType = "MERCHANT") =>
    isDemoMode()
      ? mockApi.auth.verifyOtp(phone, code, accountType)
      : apiClient
          .post<AuthSession & Partial<UserProfile>>(Endpoints.auth.otpVerify, {
            phone,
            code,
            accountType,
          })
          .then((resp) => {
            // OTP verify returns { accessToken, refreshToken, user: AuthMeResponse }.
            // Normalize the nested user envelope so the auth store receives a
            // flat profile (with store + nationalId + city) instead of losing it.
            if (resp && typeof resp === "object" && "user" in resp) {
              (resp as AuthSession).user = normalizeUserProfile(resp);
            }
            return resp;
          }),

  refresh: (token: string) =>
    isDemoMode()
      ? mockApi.auth.refresh()
      : apiClient.post<{ accessToken: string; refreshToken?: string }>(
          Endpoints.auth.refresh,
          {},
          withToken(token)
        ),

  logout: (token: string) =>
    isDemoMode()
      ? mockApi.auth.logout()
      : apiClient.post<{ ok?: boolean }>(Endpoints.auth.logout, {}, withToken(token)),

  me: (token: string) =>
    isDemoMode()
      ? mockApi.auth.me()
      : apiClient.get<UserProfile>(Endpoints.auth.me, withToken(token)).then(normalizeUserProfile),

  updateMe: async (token: string, patch: Partial<UserProfile>) => {
    if (isDemoMode()) return mockApi.auth.updateMe(patch);
    // 1) PATCH the user record with only the schema-allowed fields (empty
    //    strings stripped so Zod does not reject the whole request).
    const userPayload = toUpdateMePayload(patch);
    const mePromise = Object.keys(userPayload).length
      ? apiClient.patch<UserProfile>(Endpoints.auth.me, userPayload, withToken(token))
      : Promise.resolve({} as UserProfile);

    // 2) In parallel, forward any address/city fields to PATCH /stores/me so
    //    the city + national short code + detailed address persist on the
    //    auto-created store record (works for both individuals and merchants —
    //    the backend provisions a store for every account).
    const storePayload = toStoreAddressPayload(patch);
    let storeFailed = false;
    const storePromise = storePayload
      ? apiClient
          .patch<StoreInfo>(Endpoints.stores.me, storePayload, withToken(token))
          .catch((e) => {
            // A store save failure must not abort the user save. Record it in
            // the local `storeFailed` flag instead of swallowing it silently:
            // the merged result below carries it as a `storeUpdateFailed`
            // signal so callers (ProfilePage) can check the flag and toast a
            // partial-failure warning (user record saved, store record not).
            storeFailed = true;
            console.warn("[authApi.updateMe] store address save failed", e);
            return null;
          })
      : Promise.resolve(null);

    const [me, store] = await Promise.all([mePromise, storePromise]);
    // Merge the freshly saved store back onto the normalized user so the UI
    // sees the updated city/address immediately without a refetch.
    const merged = normalizeUserProfile(me);
    if (store) {
      merged.store = { ...(merged.store ?? {}), ...store };
    }
    return { ...merged, storeUpdateFailed: storeFailed } as typeof merged & {
      storeUpdateFailed?: boolean;
    };
  },

  updateLocale: (token: string, locale: "ar" | "en") =>
    isDemoMode()
      ? mockApi.auth.updateLocale(locale)
      : apiClient.patch<{ ok?: boolean }>(
          Endpoints.auth.locale,
          { locale },
          withToken(token)
        ),
};

/** ===== PUBLIC ===== */

export const publicApi = {
  quote: (req: QuoteRequest) =>
    isDemoMode()
      ? mockApi.public.quote(req)
      : apiClient.post<QuoteResponse | QuoteResult[]>(Endpoints.public.quote, req),

  cities: () =>
    isDemoMode()
      ? mockApi.public.cities()
      : apiClient.get<City[] | { data: City[] }>(Endpoints.public.cities),

  carriersActive: () =>
    isDemoMode()
      ? mockApi.public.carriersActive()
      : apiClient.get<Carrier[] | { data: Carrier[] }>(Endpoints.public.carriersActive),

  track: (trackingNumber: string) =>
    isDemoMode()
      ? mockApi.public.track(trackingNumber)
      : apiClient.get<TrackingResult>(Endpoints.public.track(trackingNumber)),
};

/** ===== SHIPMENTS ===== */

export const shipmentsApi = {
  quote: (token: string, req: QuoteRequest) =>
    isDemoMode()
      ? mockApi.shipments.quote(token, req)
      : apiClient.post<QuoteResponse | QuoteResult[]>(
          Endpoints.shipments.quote,
          req,
          withToken(token)
        ),

  list: (token: string, query?: Record<string, string | number>) =>
    isDemoMode()
      ? mockApi.shipments.list()
      : apiClient.get<Shipment[] | ShipmentListResponse>(
          Endpoints.shipments.list,
          { ...withToken(token), query }
        ),

  stats: (token: string) =>
    isDemoMode()
      ? mockApi.shipments.stats()
      : apiClient.get<ShipmentStats>(Endpoints.shipments.stats, withToken(token)),

  details: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.shipments.details(token, id)
      : apiClient.get<Shipment>(Endpoints.shipments.details(id), withToken(token)),

  create: (token: string, payload: CreateShipmentRequest) =>
    isDemoMode()
      ? mockApi.shipments.create(token, payload)
      : apiClient.post<Shipment>(Endpoints.shipments.create, payload, withToken(token)),

  confirm: (token: string, id: string, payload?: Record<string, unknown>) =>
    isDemoMode()
      ? mockApi.shipments.confirm(token, id)
      : apiClient.post<Shipment & { invoice?: Invoice }>(
          Endpoints.shipments.confirm(id),
          payload ?? {},
          withToken(token)
        ),

  label: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.shipments.label(token, id)
      : apiClient.get<{ url?: string }>(Endpoints.shipments.label(id), withToken(token)),

  cancel: (token: string, id: string, reason?: string) =>
    isDemoMode()
      ? mockApi.shipments.cancel(token, id)
      : apiClient.post<Shipment>(
          Endpoints.shipments.cancel(id),
          reason ? { reason } : {},
          withToken(token)
        ),
};

/** ===== CUSTOMERS (Address book — senders + receivers) =====
 *
 * Field-name mapping between the UI and the backend (CreateCustomerSchema /
 * customer.service.ts):
 *   UI.address          ↔ backend.addressText
 *   UI.shortCode        ↔ backend.nationalShortCode
 *   UI.city / UI.cityId ↔ backend.cityId (write) / cityNameAr (read)
 *   UI.shipmentsCount   ↔ backend.ordersCount
 *
 * The two normalizers below keep the UI on the friendly field names it already
 * uses while speaking the backend's dialect over the wire. This is the only
 * place that needs to change if the backend renames a field later.
 */
function normalizeCustomer(c: any): Customer {
  if (!c || typeof c !== "object") return c;
  const obj = c as Record<string, any>;
  return {
    ...obj,
    name: obj.name ?? obj.fullName ?? "",
    fullName: obj.fullName ?? obj.name ?? "",
    city: obj.city ?? obj.cityNameAr ?? obj.cityName ?? obj.district ?? "",
    cityName: obj.cityName ?? obj.cityNameAr ?? obj.city ?? obj.district ?? "",
    cityId: obj.cityId ?? obj.city_id ?? undefined,
    address: obj.address ?? obj.addressText ?? "",
    shortCode: obj.shortCode ?? obj.nationalShortCode ?? "",
    shipmentsCount: obj.shipmentsCount ?? obj.ordersCount ?? 0,
  } as Customer;
}

function normalizeCustomersList(r: any): Customer[] {
  const arr: any[] = Array.isArray(r)
    ? r
    : Array.isArray((r as { data?: any[] })?.data)
      ? (r as { data: any[] }).data
      : [];
  return arr.map(normalizeCustomer);
}

/** Build the backend-shaped create/update payload from the UI form fields. */
function toBackendCustomerPayload(p: Partial<Customer> & Record<string, any>) {
  const out: Record<string, unknown> = {
    name: p.name ?? p.fullName,
    phone: p.phone,
  };
  let resolvedCityId = p.cityId;
  const rawCityText = typeof p.city === "string" ? p.city.trim() : "";
  if (!resolvedCityId && rawCityText) {
    const cachedCities = readSwr<City[]>("public:cities") ?? [];
    const matched = cachedCities.find(
      (c) =>
        c.id === rawCityText ||
        c.nameAr?.trim() === rawCityText ||
        c.nameEn?.trim().toLowerCase() === rawCityText.toLowerCase() ||
        c.code?.trim().toLowerCase() === rawCityText.toLowerCase()
    );
    if (matched) resolvedCityId = matched.id;
  }
  if (resolvedCityId) out.cityId = resolvedCityId;
  if (p.district ?? rawCityText) {
    out.district = p.district ?? rawCityText;
  }
  // Backend reads addressText — only send it when there's something to say.
  if (p.address ?? p.addressText) out.addressText = p.address ?? p.addressText;
  if (p.shortCode ?? p.nationalShortCode)
    out.nationalShortCode = p.shortCode ?? p.nationalShortCode;
  if (p.notes) out.notes = p.notes;
  if (p.type) out.type = p.type;
  if (p.email) out.email = p.email;
  return out;
}

export const customersApi = {
  list: (token: string, query?: Record<string, string | number>) =>
    isDemoMode()
      ? mockApi.customers.list()
      : apiClient
          .get<Customer[] | { data: Customer[]; total?: number }>(
            Endpoints.customers.list,
            { ...withToken(token), query }
          )
          .then(normalizeCustomersList),

  create: (token: string, payload: Partial<Customer>) =>
    isDemoMode()
      ? mockApi.customers.create(token, payload)
      : apiClient
          .post<Customer>(Endpoints.customers.create, toBackendCustomerPayload(payload), withToken(token))
          .then(normalizeCustomer),

  details: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.customers.details(token, id)
      : apiClient
          .get<Customer>(Endpoints.customers.details(id), withToken(token))
          .then(normalizeCustomer),

  update: (token: string, id: string, patch: Partial<Customer>) =>
    isDemoMode()
      ? mockApi.customers.update(token, id, patch)
      : apiClient
          .patch<Customer>(Endpoints.customers.details(id), toBackendCustomerPayload(patch), withToken(token))
          .then(normalizeCustomer),

  delete: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.customers.delete(token, id)
      : apiClient.delete<{ ok?: boolean }>(Endpoints.customers.details(id), withToken(token)),
};

/** ===== STORES ===== */

export const storesApi = {
  me: (token: string) =>
    isDemoMode()
      ? mockApi.stores.me()
      : apiClient.get<StoreInfo>(Endpoints.stores.me, withToken(token)),

  /**
   * PATCH /stores/me.
   *
   * The backend validates optional numeric/regex fields (vatNumber 15 digits,
   * crNumber 4–20 digits, whatsappNumber E.164) with Zod. An empty string ""
   * fails those regexes, so leaving an optional field blank would 400 the
   * whole PATCH — and lose every other store field the merchant just edited.
   * We therefore drop empty strings here (turning "blank" into "omit"), and
   * resolve cityId from a city name when the caller passed text.
   */
  update: (token: string, patch: Partial<StoreInfo>) => {
    if (isDemoMode()) return mockApi.stores.update(token, patch);
    const out: Record<string, unknown> = {};
    const setStr = (key: string, value: unknown) => {
      if (value === undefined) return;
      if (typeof value === "string" && value.trim() === "") return;
      out[key] = value;
    };
    setStr("name", patch.name ?? patch.storeName);
    setStr("storeName", patch.storeName ?? patch.name);
    setStr("phone", patch.phone);
    setStr("whatsappNumber", patch.whatsappNumber);
    setStr("vatNumber", patch.vatNumber);
    setStr("commercialRegister", patch.commercialRegister);
    setStr("crNumber", patch.crNumber ?? patch.commercialRegister);
    setStr("district", patch.district);
    setStr("addressText", patch.addressText ?? patch.address);
    setStr("nationalShortCode", patch.nationalShortCode ?? patch.shortCode);
    // Resolve cityId from a city name when the caller passed text.
    const cityId = patch.cityId ?? resolveCityId(patch.city ?? patch.cityNameAr);
    if (cityId) out.cityId = cityId;
    return apiClient.patch<StoreInfo>(Endpoints.stores.me, out, withToken(token));
  },
};

/** ===== WALLET ===== */

export const walletApi = {
  balance: (token: string) =>
    isDemoMode()
      ? mockApi.wallet.balance()
      : apiClient.get<Wallet>(Endpoints.wallet.balance, withToken(token)),

  transactions: (token: string, query?: Record<string, string | number>) =>
    isDemoMode()
      ? mockApi.wallet.transactions()
      : apiClient.get<WalletTransaction[] | WalletTransactionPage>(
          Endpoints.wallet.transactions,
          { ...withToken(token), query }
        ),

  topup: (token: string, req: MoyasarTopupRequest) =>
    isDemoMode()
      ? mockApi.wallet.topup(token, req)
      : apiClient.post<TopupResult>(Endpoints.wallet.topup, req, withToken(token)),

  /**
   * Create a Moyasar Payment Intent for inline (embedded) payment —
   * POST /wallet/topup/intent. Returns the single-use client_secret that
   * the self-hosted Moyasar.js form consumes (use_payment_intent mode).
   * Sensitive POST → apiClient already attaches an Idempotency-Key.
   */
  topupIntent: (token: string, req: TopupIntentRequest) =>
    isDemoMode()
      ? mockApi.wallet.topup(token, req)
      : apiClient.post<TopupIntentResult>(Endpoints.wallet.topupIntent, req, withToken(token)),

  /**
   * Server-side payment reconciliation — POST /wallet/topup/{id}/verify.
   * The backend asks Moyasar (with the secret key) whether the intent's
   * payment succeeded, then credits the wallet idempotently (TOPUP:{id}).
   * Falls back gracefully when the endpoint is not deployed (404).
   */
  topupVerify: (token: string, id: string) =>
    apiClient.post<VerifyTopupResult>(Endpoints.wallet.topupVerify(id), {}, withToken(token)),

  topupStatus: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.wallet.topupStatus(token, id)
      : apiClient.get<TopupResult>(Endpoints.wallet.topupStatus(id), withToken(token)),

  topupBankTransfer: (token: string, req: BankTransferTopupRequest) =>
    isDemoMode()
      ? mockApi.wallet.topupBankTransfer(token, req)
      : apiClient.post<TopupResult>(
          Endpoints.wallet.topupBankTransfer,
          req,
          withToken(token)
        ),

  bankTransferInstructions: (token: string) =>
    isDemoMode()
      ? mockApi.wallet.bankTransferInstructions()
      : apiClient.get<Record<string, unknown>>(
          Endpoints.wallet.topupBankTransferInstructions,
          withToken(token)
        ),

  codSummary: (token: string) =>
    isDemoMode()
      ? mockApi.wallet.codSummary()
      : apiClient.get<Record<string, unknown>>(Endpoints.wallet.codSummary, withToken(token)),

  /** Withdraw available balance / COD to a saved bank account. */
  withdraw: (token: string, req: { amount: number; amountHal?: number; bankAccountId: string; note?: string }) =>
    isDemoMode()
      ? mockApi.wallet.withdraw(token, req)
      : apiClient.post<{ ok: boolean; transactionId: string; status: string }>(
          "/wallet/withdraw",
          req,
          withToken(token)
        ),

};

/** ===== SAVED BANK ACCOUNTS — managed on the user profile =====
 *  Lets merchants save multiple IBANs and reuse them for bank-transfer topups
 *  and COD/balance withdrawals. In demo: stored on mockUser.savedBankAccounts.
 *  In real: stored server-side per user (POST /bank-accounts CRUD). */

export interface SavedBankAccount {
  id: string;
  label: string;
  accountHolderName: string;
  bankName: string;
  iban: string;
  isDefault: boolean;
  createdAt: string;
}

export const bankAccountsApi = {
  list: (token: string) =>
    isDemoMode()
      ? mockApi.bankAccounts.list()
      : apiClient.get<SavedBankAccount[]>("/bank-accounts", withToken(token)),

  create: (token: string, payload: Omit<SavedBankAccount, "id" | "createdAt">) =>
    isDemoMode()
      ? mockApi.bankAccounts.create(payload)
      : apiClient.post<SavedBankAccount>("/bank-accounts", payload, withToken(token)),

  update: (token: string, id: string, patch: Partial<SavedBankAccount>) =>
    isDemoMode()
      ? mockApi.bankAccounts.update(id, patch)
      : apiClient.patch<SavedBankAccount>(
          `/bank-accounts/${encodeURIComponent(id)}`,
          patch,
          withToken(token)
        ),

  delete: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.bankAccounts.delete(id)
      : apiClient.delete<{ ok: boolean }>(
          `/bank-accounts/${encodeURIComponent(id)}`,
          withToken(token)
        ),
};

/** Verify the user's password (for sensitive confirmations like withdrawals,
 *  bank-account edits, topup confirmation) without re-submitting bank details. */
export const securityApi = {
  verifyPassword: (token: string, password: string) =>
    isDemoMode()
      ? mockApi.verifyPassword(token, password)
      : apiClient.post<{ ok: boolean }>("/auth/verify-password", { password }, withToken(token)),
};

/** ===== INVOICES ===== */

export const invoicesApi = {
  list: (token: string, query?: Record<string, string | number>) =>
    isDemoMode()
      ? mockApi.invoices.list()
      : apiClient.get<Invoice[] | { data: Invoice[]; total?: number }>(
          Endpoints.invoices.list,
          { ...withToken(token), query }
        ),

  details: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.invoices.details(token, id)
      : apiClient.get<Invoice>(Endpoints.invoices.details(id), withToken(token)),

  pdf: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.invoices.pdf(token, id)
      : apiClient.get<{ url?: string }>(Endpoints.invoices.pdf(id), withToken(token)),
};

/** ===== NOTIFICATIONS ===== */

export const notificationsApi = {
  list: (token: string) =>
    isDemoMode()
      ? mockApi.notifications.list()
      : apiClient.get<NotificationItem[] | { data: NotificationItem[] }>(
          Endpoints.notifications.list,
          withToken(token)
        ),

  /** Fetch notifications + unreadCount in one call. The backend returns
   *  { data: [...], unreadCount: N } (simplified pagination, no meta). */
  listWithCount: (token: string) =>
    isDemoMode()
      ? mockApi.notifications.list()
      : apiClient.get<NotificationsListResponse | NotificationItem[]>(
          Endpoints.notifications.list,
          withToken(token)
        ),

  markRead: (token: string, ids?: string[]) =>
    isDemoMode()
      ? mockApi.notifications.markRead(token, ids)
      : apiClient.post<{ ok?: boolean }>(
          Endpoints.notifications.read,
          ids ? { ids } : {},
          withToken(token)
        ),

  /** Mark ALL notifications as read: POST /notifications/read { all: true }. */
  markAllRead: (token: string) =>
    isDemoMode()
      ? mockApi.notifications.markRead(token)
      : apiClient.post<{ ok?: boolean }>(
          Endpoints.notifications.read,
          { all: true },
          withToken(token)
        ),

  /** Fetch the VAPID public key (base64url) for PushManager.subscribe. */
  vapidPublicKey: (token: string) =>
    apiClient.get<VapidPublicKeyResponse>(
      Endpoints.notifications.vapidPublicKey,
      withToken(token)
    ),

  /** Send a push subscription to the backend. The backend accepts either a
   *  nested `subscription` object or flat `endpoint` + `keys`. */
  pushSubscribe: (
    token: string,
    payload: {
      subscription?: {
        endpoint: string;
        keys: { p256dh: string; auth: string };
        expirationTime?: number | null;
      };
      endpoint?: string;
      keys?: { p256dh: string; auth: string };
      fcmToken?: string;
      platform?: "WEB_PWA" | "ANDROID_STORE" | "IOS_STORE" | "DESKTOP";
      userAgent?: string;
    }
  ) =>
    apiClient.post<PushSubscribeResponse>(
      Endpoints.notifications.pushSubscribe,
      payload,
      withToken(token)
    ),

  /** Remove a push subscription by endpoint, subscriptionId, or all. */
  pushUnsubscribe: (
    token: string,
    payload: { endpoint?: string; subscriptionId?: string; all?: boolean }
  ) =>
    apiClient.post<PushUnsubscribeResponse>(
      Endpoints.notifications.pushUnsubscribe,
      payload,
      withToken(token)
    ),

  /** Fetch the current push subscription status + registered devices. */
  pushStatus: (token: string) =>
    apiClient.get<PushStatusResponse>(
      Endpoints.notifications.pushStatus,
      withToken(token)
    ),
};

/** ===== ADDRESS RESOLUTION ===== */

export const addressLookupApi = {
  lookup: (token: string, code: string) =>
    isDemoMode()
      ? mockApi.customers.lookupByCode(code)
      : apiClient.get<ShortCodeLookupResult>(Endpoints.customers.lookupByCode, {
          ...withToken(token),
          query: { code: code.trim().toUpperCase() },
        }),
};

/** ===== WEIGHT DISPUTES ===== */

export const weightDisputesApi = {
  list: (token: string, query?: Record<string, string | number>) =>
    isDemoMode()
      ? mockApi.weightDisputes.list(query)
      : apiClient.get<WeightDisputeListResponse | WeightDispute[]>(
          Endpoints.weightDisputes.list,
          { ...withToken(token), query }
        ),

  create: (token: string, shipmentId: string, payload: CreateWeightDisputeRequest) =>
    isDemoMode()
      ? mockApi.weightDisputes.create(shipmentId, payload)
      : apiClient.post<WeightDispute>(
          Endpoints.weightDisputes.createForShipment(shipmentId),
          payload,
          withToken(token)
        ),

  details: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.weightDisputes.details(id)
      : apiClient.get<WeightDispute>(Endpoints.weightDisputes.details(id), withToken(token)),

  attach: (token: string, id: string, upload: UploadedFileReceipt) =>
    isDemoMode()
      ? mockApi.weightDisputes.attach(id, upload)
      : apiClient.post<WeightDisputeAttachmentReceipt>(
          Endpoints.weightDisputes.attachments(id),
          upload,
          withToken(token)
        ),
};

/** ===== CARRIER CAPABILITIES ===== */

export const carrierCapabilitiesApi = {
  get: (code: string) =>
    isDemoMode()
      ? mockApi.public.carrierCapabilities(code)
      : apiClient.get<CarrierCapabilityResponse>(Endpoints.public.carrierCapabilities(code)),
};

/** ===== INTEGRATIONS & DELIVERY EVENTS ===== */

export const integrationsApi = {
  overview: (token: string) =>
    isDemoMode()
      ? mockApi.integrations.overview()
      : apiClient.get<IntegrationsOverview>(Endpoints.integrations.overview, withToken(token)),

  events: (token: string, query?: Record<string, string | number>) =>
    isDemoMode()
      ? mockApi.integrations.events(query)
      : apiClient.get<IntegrationEventListResponse | IntegrationEvent[]>(
          Endpoints.integrations.events,
          { ...withToken(token), query }
        ),

  eventDetails: (token: string, id: string) =>
    isDemoMode()
      ? mockApi.integrations.eventDetails(id)
      : apiClient.get<IntegrationEventDetails>(
          Endpoints.integrations.eventDetails(id),
          withToken(token)
        ),

  connectWhatsApp: (token: string) =>
    isDemoMode()
      ? Promise.reject(new Error("ربط واتساب الحقيقي غير متاح في وضع التجربة"))
      : apiClient.post<WhatsAppConnectResponse>(
          Endpoints.integrations.whatsappConnect,
          {},
          withToken(token)
        ),

  disconnectWhatsApp: (token: string) =>
    isDemoMode()
      ? Promise.reject(new Error("إدارة اتصال واتساب الحقيقي غير متاحة في وضع التجربة"))
      : apiClient.post<{ ok: boolean }>(
          Endpoints.integrations.whatsappDisconnect,
          {},
          withToken(token)
        ),
};

/** ===== UPLOADS ===== */

export interface UploadedFileReceipt {
  fileId: string;
  storageKey: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
}

export interface WeightDisputeAttachmentReceipt extends UploadedFileReceipt {
  id?: string;
  downloadUrl?: string;
}

export const uploadsApi = {
  presign: (token: string, payload: Record<string, unknown>) =>
    apiClient.post<import("@/types/api").PresignedUploadResponse>(
      Endpoints.uploads.presign,
      payload,
      withToken(token)
    ),

  uploadWeightEvidence: async (
    token: string,
    disputeId: string,
    file: File
  ): Promise<UploadedFileReceipt> => {
    if (isDemoMode()) {
      return {
        fileId: `demo-file-${Date.now()}`,
        storageKey: `demo/weight-disputes/${disputeId}/${file.name}`,
        fileName: file.name,
        mimeType: file.type || "application/octet-stream",
        sizeBytes: file.size,
      };
    }

    const signed = await uploadsApi.presign(token, {
      purpose: "WEIGHT_DISPUTE_EVIDENCE",
      resourceType: "WEIGHT_DISPUTE",
      resourceId: disputeId,
      fileName: file.name,
      mimeType: file.type,
      sizeBytes: file.size,
    });

    // The backend returns a RELATIVE upload URL ("/api/v1/uploads/store?...")
    // because it has no public hostname of its own. The previous code did
    // `new URL(signed.uploadUrl)` which throws "Invalid URL" on a relative
    // path, and even if it hadn't, the browser would POST directly to the
    // frontend host (→ 404) and skip the Authorization header the
    // `/uploads/store` route requires. Route relative URLs through the proxy
    // and attach the bearer token; only absolute URLs go straight to the host.
    const isRelative = signed.uploadUrl.startsWith("/");
    const targetUrl = isRelative
      ? proxifyBackendUrl(signed.uploadUrl) ?? signed.uploadUrl
      : signed.uploadUrl;

    if (!isRelative) {
      const parsedUrl = new URL(signed.uploadUrl);
      if (parsedUrl.protocol !== "https:") {
        throw new Error("رابط رفع الملف يجب أن يستخدم HTTPS");
      }
    }

    const uploadHeaders: Record<string, string> = {
      ...(signed.headers ?? {}),
    };
    if (isRelative && token) {
      // The proxy forwards this to the backend's /uploads/store, which is
      // authenticated (unlike an S3 presign URL, which is self-authorizing).
      uploadHeaders["Authorization"] = `Bearer ${token}`;
    }

    const response = await fetch(targetUrl, {
      method: signed.method || "PUT",
      headers: uploadHeaders,
      body: file,
    });
    if (!response.ok) {
      throw new Error(`فشل رفع المرفق (HTTP ${response.status})`);
    }

    return {
      fileId: signed.fileId,
      storageKey: signed.storageKey,
      fileName: file.name,
      mimeType: file.type || "application/octet-stream",
      sizeBytes: file.size,
    };
  },
};

/** Export PaymentMode for forms */
export type { PaymentMode };
