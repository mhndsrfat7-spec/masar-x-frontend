/**
 * Masar X — API types derived from the live OpenAPI spec at
 * https://YOUR_BACKEND_DOMAIN/api/v1/openapi.json
 *
 * Schemas are tuned to match the REAL backend response shapes we
 * discovered through live testing (e.g. halalas for prices, EN enums
 * for accountType and paymentMode, exact carrier shape).
 */

export type ApiResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: ApiError };

export interface ApiError {
  status: number;
  code?: string;
  message?: string;
  messageAr?: string;
  messageEn?: string;
  details?: unknown;
  raw?: unknown;
}

/** Backend uses UPPERCASE enum values */
export type AccountType = "MERCHANT" | "INDIVIDUAL";

/** Backwards-compatible alias for the UI */
export type AccountTypeAlias = "merchant" | "customer";

export interface AuthSession {
  accessToken: string;
  refreshToken?: string;
  expiresAt?: number;
  accountType: AccountType;
  phone?: string;
  user?: UserProfile;
}

export interface PasswordLoginRequest {
  phone: string;
  password: string;
  accountType: AccountType;
}

export interface PasswordRecoveryRequest {
  phone: string;
  accountType: AccountType;
}

export interface PasswordResetRequest extends PasswordRecoveryRequest {
  code: string;
  newPassword: string;
}

export interface PasswordChangeRequest {
  /**
   * The user's current password. Optional on the backend (`.min(1).optional()`)
   * so the OTP-verified registration flow can set a first password without one.
   * Send only `{ newPassword }` in that case — an empty string would be rejected
   * by the `.min(1)` validator.
   */
  currentPassword?: string;
  newPassword: string;
}

export interface PasswordActionResponse {
  ok: boolean;
  message?: string;
  expiresInSec?: number;
}

export interface UserProfile {
  id?: string;
  name?: string;
  fullName?: string;
  phone?: string;
  email?: string;
  accountType?: AccountType;
  role?: "CUSTOMER" | "MERCHANT" | "STAFF" | "ADMIN" | "SUPER_ADMIN" | string;
  status?: string;
  nationalId?: string;
  /** Backend alias for nationalId (national id / iqama). */
  nationalIdOrIqama?: string;
  bankName?: string;
  iban?: string;
  /** Backend alias for the bank account holder name. */
  bankHolder?: string;
  bankAccountHolder?: string;
  city?: string;
  cityId?: string;
  address?: string;
  /** Saudi Post short code (SPL), e.g. "RRRD2929". */
  shortCode?: string;
  nationalShortCode?: string;
  /** Preferred payment mode for new shipments (PREPAID | COD). */
  preferredPaymentMode?: PaymentMode;
  /** Avatar / store logo URL returned by the uploads flow. */
  avatarUrl?: string;
  locale?: "ar" | "en";
  /** New-user flag returned by the OTP verify + login envelopes. */
  isNewUser?: boolean;
  /** Profile completion percentage (0–100) returned by auth/me. */
  completion?: number;
  store?: StoreInfo;
  // backend sometimes nests extra fields
  merchant?: {
    id?: string;
    name?: string;
    storeName?: string;
    status?: string;
    balance?: number;
  };
  wallet?: {
    balanceHal?: number;
    currency?: string;
  };
  createdAt?: string;
  updatedAt?: string;
  [k: string]: unknown;
}

export interface StoreInfo {
  id?: string;
  name?: string;
  storeName?: string;
  legalName?: string;
  phone?: string;
  email?: string;
  /** WhatsApp number for store notifications. */
  whatsappNumber?: string;
  city?: string;
  cityNameAr?: string;
  cityId?: string;
  district?: string;
  address?: string;
  addressText?: string;
  shortCode?: string;
  nationalShortCode?: string;
  vatNumber?: string;
  commercialRegister?: string;
  crNumber?: string;
  status?: string;
  balance?: number;
  balanceHal?: number;
  [k: string]: unknown;
}

export interface ShipmentPackage {
  id?: string;
  weight?: number;
  weightGrams?: number;
  length?: number;
  width?: number;
  height?: number;
  description?: string;
  quantity?: number;
  [k: string]: unknown;
}

export interface CreateShipmentRequest {
  recipient?: { name: string; phone: string; cityId: string; address: string; shortAddress?: string };
  pkg?: { itemsDescription: string; weightGrams: number };
  quantity?: number;
  paymentMode: PaymentMode;
  codAmountHal?: number;
  preferredCarrierCode?: string;
  /** Legacy mock adapter fields; real requests use recipient/pkg above. */
  totalHal?: number;
  weightGrams?: number;
  shippingPriceHal?: number;
  vatHal?: number;
  senderAddressCode?: string;
  senderName?: string;
  senderPhone?: string;
  senderCity?: string;
  senderCityId?: string;
  senderAddress?: string;
  receiverName?: string;
  receiverPhone?: string;
  receiverCity?: string;
  receiverCityId?: string;
  receiverAddress?: string;
  carrier?: string;
  carrierCode?: string;
  carrierName?: string;
  carrierNameAr?: string;
  serviceType?: string;
  codAmount?: number;
  weight?: number;
  pieces?: number;
  notes?: string;
  packages?: ShipmentPackage[];
  /** Per-carrier custom fields (backend CreateShipmentSchema.carrierFields). */
  carrierFields?: Record<string, string | number | boolean>;
}

export type ShipmentStatus =
  | "DRAFT"
  | "PENDING"
  | "PROCESSING"
  | "IN_TRANSIT"
  | "OUT_FOR_DELIVERY"
  | "DELIVERED"
  | "CANCELLED"
  | "RETURNED"
  | "FAILED"
  | string;

/** Payment mode — backend uses UPPERCASE */
export type PaymentMode = "PREPAID" | "COD";

export interface Shipment {
  id: string;
  trackingNumber?: string;
  reference?: string;
  status: ShipmentStatus;
  // Sender
  senderName?: string;
  senderPhone?: string;
  senderCity?: string;
  senderCityId?: string;
  senderAddress?: string;
  // Receiver
  receiverName?: string;
  receiverPhone?: string;
  receiverCity?: string;
  receiverCityId?: string;
  receiverAddress?: string;
  // Carrier & service
  carrier?: string;
  carrierCode?: string;
  carrierName?: string;
  carrierNameAr?: string;
  carrierId?: string;
  serviceType?: string;
  serviceCode?: string;
  // Payment
  paymentMethod?: PaymentMode | string;
  paymentMode?: PaymentMode;
  codAmount?: number;
  codAmountHal?: number;
  // Pricing (halalas)
  price?: number;
  totalHal?: number;
  shippingPriceHal?: number;
  vatHal?: number;
  codFeeHal?: number;
  codCommissionHal?: number;
  chargeableGrams?: number;
  currency?: string;
  // Misc
  weight?: number;
  weightGrams?: number;
  pieces?: number;
  quantity?: number;
  notes?: string;
  etaMinDays?: number;
  etaMaxDays?: number;
  etaTextAr?: string;
  createdAt?: string;
  updatedAt?: string;
  packages?: ShipmentPackage[];
  history?: ShipmentHistoryItem[];
  events?: ShipmentHistoryItem[];
  timeline?: ShipmentHistoryItem[];
  [k: string]: unknown;
}

export interface ShipmentListResponse {
  data: Shipment[];
  meta?: { page?: number; limit?: number; pageSize?: number; total?: number; totalPages?: number; [key: string]: unknown };
  pagination?: { page?: number; limit?: number; total?: number; totalPages?: number; [key: string]: unknown };
}

export interface ShipmentHistoryItem {
  status?: ShipmentStatus;
  description?: string;
  message?: string;
  messageAr?: string;
  location?: string;
  city?: string;
  timestamp?: string;
  createdAt?: string;
  [k: string]: unknown;
}

export interface ShipmentStats {
  total?: number;
  draft?: number;
  pending?: number;
  processing?: number;
  inTransit?: number;
  in_transit?: number;
  outForDelivery?: number;
  out_for_delivery?: number;
  delivered?: number;
  cancelled?: number;
  canceled?: number;
  returned?: number;
  failed?: number;
  codTotal?: number;
  codPending?: number;
  codCollected?: number;
  totalValue?: number;
  totalValueHal?: number;
  [k: string]: unknown;
}

/** Quote request — matches the REAL backend schema */
export interface QuoteRequest {
  originCityId?: string;
  destCityId?: string;
  senderCityId?: string;
  receiverCityId?: string;
  carrierId?: string;
  carrier?: string;
  serviceType?: string;
  packages: Array<{
    weightGrams: number;
    length?: number;
    width?: number;
    height?: number;
    description: string;
    quantity?: number;
  }>;
  paymentMode: PaymentMode;
  codAmountHal?: number;
  [k: string]: unknown;
}

/** Quote result — halalas */
export interface QuoteResult {
  carrierId?: string;
  carrierCode?: string;
  carrierNameAr?: string;
  carrierNameEn?: string;
  carrierName?: string;
  serviceCode?: string;
  serviceType?: string;
  chargeableGrams?: number;
  carrierNetHal?: number;
  marginHal?: number;
  shippingPriceHal?: number;
  codFeeHal?: number;
  vatHal?: number;
  totalHal?: number;
  codCommissionHal?: number;
  etaMinDays?: number;
  etaMaxDays?: number;
  etaTextAr?: string;
  weightBreakdown?: {
    mode?: string;
    quantity?: number;
    actualGrams?: number;
    volumetricGrams?: number;
    chargeableGrams?: number;
  };
  // For backwards-compat with mock
  price?: number;
  currency?: string;
  estimatedDays?: number;
  [k: string]: unknown;
}

export interface QuoteResponse {
  best?: QuoteResult;
  quotes?: QuoteResult[];
}

export interface Wallet {
  balance?: number;
  balanceHal?: number;
  currency?: string;
  pending?: number;
  pendingHal?: number;
  codPending?: number;
  codPendingHal?: number;
  codCollected?: number;
  codCollectedHal?: number;
  negativeBalance?: boolean;
  [k: string]: unknown;
}

export type TxType =
  | "TOPUP"
  | "SHIPMENT"
  | "REFUND"
  | "COD"
  | "FEE"
  | "ADJUSTMENT"
  | "topup"
  | "shipment"
  | "refund"
  | "cod"
  | "fee"
  | "adjustment"
  | string;

export type TxDirection = "in" | "out" | "IN" | "OUT" | "CREDIT" | "DEBIT";

export interface WalletTransaction {
  id: string;
  type?: TxType;
  direction?: TxDirection;
  amount?: number;
  amountHal?: number;
  currency?: string;
  description?: string;
  descriptionAr?: string;
  reference?: string;
  status?: string;
  createdAt?: string;
  balanceAfter?: number;
  balanceAfterHal?: number;
  [k: string]: unknown;
}

export interface WalletTransactionPage {
  data: WalletTransaction[];
  meta?: {
    page?: number;
    limit?: number;
    pageSize?: number;
    total?: number;
    totalPages?: number;
    [key: string]: unknown;
  };
  pagination?: {
    page?: number;
    limit?: number;
    total?: number;
    totalPages?: number;
    [key: string]: unknown;
  };
  total?: number;
}

export interface MoyasarTopupRequest {
  amountHal: number;
  method: "MOYASAR_CARD" | "MOYASAR_APPLE_PAY";
  saveCard?: boolean;
}

/** Request body documented for POST /wallet/topup/bank-transfer. */
export interface BankTransferTopupRequest {
  amountHal: number;
  senderName: string;
  reference: string;
  bankName: string;
}

export interface TopupResult {
  id: string;
  topupId?: string;
  status?: string;
  amount?: number;
  amountHal?: number;
  checkoutUrl?: string;
  paymentUrl?: string;
  moyasarId?: string;
  [k: string]: unknown;
}

/** Request body for POST /wallet/topup/intent (Moyasar Payment Intent V3). */
export interface TopupIntentRequest {
  amountHal: number;
  method: "MOYASAR_CARD" | "MOYASAR_APPLE_PAY";
  saveCard?: boolean;
}

/**
 * Response of POST /wallet/topup/intent — creates a Moyasar Payment Intent
 * server-side and returns the single-use client_secret for the inline
 * Moyasar.js form (use_payment_intent mode). Field names are the fixed
 * backend contract (v2.7.7 OpenAPI).
 */
export interface TopupIntentResult {
  topupId: string;
  paymentIntentId: string;
  clientSecret: string;
  amountHal: number;
  currency: string;
  expiresAt: string;
}

/** Response of POST /wallet/topup/{id}/verify — server-side reconciliation. */
export interface VerifyTopupResult {
  topupId: string;
  status: "PAID" | "PENDING" | "FAILED" | "CANCELED" | string;
  amountHal: number;
  creditedNow?: boolean;
  messageAr?: string;
}

/** Customer / Address book entry — represents both sender & receiver contacts */
export interface Customer {
  id: string;
  name?: string;
  fullName?: string;
  phone?: string;
  email?: string;
  city?: string;
  cityName?: string;
  cityId?: string;
  address?: string;
  shortCode?: string;
  notes?: string;
  type?: "SENDER" | "RECEIVER" | "BOTH" | string;
  shipmentsCount?: number;
  createdAt?: string;
  updatedAt?: string;
  [k: string]: unknown;
}


/** Short-code lookup — authenticated resolution for SPL address codes and customer aliases. */
export interface ShortCodeLookupResult {
  code: string;
  source: "SPL" | "CUSTOMER_ALIAS" | "CUSTOMER_ID";
  contact: Customer;
  resolvedAt?: string;
}

export type WeightDisputeStatus =
  | "SUBMITTED"
  | "UNDER_REVIEW"
  | "NEED_MORE_INFO"
  | "APPROVED"
  | "REJECTED"
  | "CLOSED";

export type WeightDisputeReasonCode =
  | "WEIGHT_MISMATCH"
  | "DIMENSION_MISMATCH"
  | "DUPLICATE_CHARGE"
  | "OTHER";

export interface WeightDisputeAttachment {
  id: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  downloadUrl?: string;
  createdAt?: string;
}

export interface WeightDispute {
  id: string;
  shipmentId: string;
  trackingNumber?: string;
  carrierCode?: string;
  carrierNameAr?: string;
  reasonCode: WeightDisputeReasonCode;
  description: string;
  status: WeightDisputeStatus;
  customerMeasuredWeightGrams?: number;
  carrierMeasuredWeightGrams?: number;
  chargeDifferenceHal?: number;
  resolutionMessage?: string;
  attachments?: WeightDisputeAttachment[];
  createdAt: string;
  updatedAt?: string;
}

export interface CreateWeightDisputeRequest {
  reasonCode: WeightDisputeReasonCode;
  description: string;
  customerMeasuredWeightGrams?: number;
  requestedReview: true;
}

export interface WeightDisputeListResponse {
  data: WeightDispute[];
  total: number;
  limit: number;
  offset: number;
}

export interface CarrierCustomFieldOption {
  label: string;
  value: string;
}

export interface CarrierCustomField {
  key: string;
  labelAr: string;
  labelEn?: string;
  type: "TEXT" | "NUMBER" | "SELECT" | "BOOLEAN" | "DATE";
  required: boolean;
  placeholder?: string;
  options?: CarrierCustomFieldOption[];
  min?: number;
  max?: number;
  pattern?: string;
  helpTextAr?: string;
}

export interface CarrierCapabilityResponse {
  carrier: Carrier;
  capabilities: string[];
  services: CarrierService[];
  customFields: CarrierCustomField[];
  updatedAt?: string;
}

export type IntegrationStatus = "CONNECTED" | "PENDING" | "ERROR" | "NOT_CONFIGURED" | "DISCONNECTED";
export type IntegrationProvider = "WHATSAPP" | "MOYASAR" | "PAYPAL" | "CARRIER";

export interface IntegrationConnection {
  id: string;
  provider: IntegrationProvider;
  nameAr: string;
  status: IntegrationStatus;
  connectedAt?: string;
  lastCheckedAt?: string;
  lastErrorCode?: string;
  lastErrorMessageAr?: string;
  publicDetails?: Record<string, string | number | boolean | null>;
}

export interface IntegrationsOverview {
  connections: IntegrationConnection[];
  whatsapp?: {
    status: IntegrationStatus;
    displayPhoneNumber?: string;
    verifiedName?: string;
    businessAccountId?: string;
    phoneNumberId?: string;
    webhookVerified?: boolean;
    lastInboundAt?: string;
    lastOutboundAt?: string;
  };
  updatedAt?: string;
}

export interface IntegrationEvent {
  id: string;
  provider: IntegrationProvider;
  eventType: string;
  direction: "INBOUND" | "OUTBOUND" | "INTERNAL";
  status: "RECEIVED" | "PROCESSED" | "FAILED" | "IGNORED" | "RETRYING";
  externalId?: string;
  resourceType?: string;
  resourceId?: string;
  summaryAr?: string;
  errorCode?: string;
  errorMessageAr?: string;
  occurredAt: string;
  processedAt?: string;
}

export interface IntegrationEventListResponse {
  data: IntegrationEvent[];
  total: number;
  limit: number;
  offset: number;
}

export interface IntegrationEventDetails extends IntegrationEvent {
  safePayload?: Record<string, unknown>;
  safeResponse?: Record<string, unknown>;
  attemptCount?: number;
}

export interface WhatsAppConnectResponse {
  authorizationUrl: string;
  expiresAt: string;
}

export interface PresignedUploadResponse {
  uploadUrl: string;
  fileId: string;
  storageKey: string;
  method: "PUT";
  headers?: Record<string, string>;
  expiresAt: string;
}

export interface Invoice {
  id: string;
  number?: string;
  invoiceNumber?: string;
  shipmentId?: string;
  trackingNumber?: string;
  amount?: number;
  amountHal?: number;
  subtotal?: number;
  subtotalHal?: number;
  vat?: number;
  vatHal?: number;
  total?: number;
  totalHal?: number;
  currency?: string;
  status?: string;
  createdAt?: string;
  issueDate?: string;
  pdfUrl?: string;
  printUrl?: string;
  [k: string]: unknown;
}

export interface NotificationItem {
  id: string;
  type?: string;
  title?: string;
  titleAr?: string;
  body?: string;
  bodyAr?: string;
  message?: string;
  read?: boolean;
  isRead?: boolean;
  createdAt?: string;
  actionUrl?: string;
  link?: string;
  [k: string]: unknown;
}

/** Response shape for GET /notifications — list + unread count. */
export interface NotificationsListResponse {
  data: NotificationItem[];
  unreadCount?: number;
  [k: string]: unknown;
}

/** Response shape for GET /notifications/vapid-public-key. */
export interface VapidPublicKeyResponse {
  publicKey: string;
  enabled: boolean;
  [k: string]: unknown;
}

/** Response shape for GET /notifications/push-status. */
export interface PushStatusResponse {
  enabled?: boolean;
  subscribed?: boolean;
  devices?: Array<{
    id?: string;
    endpoint?: string;
    platform?: string;
    createdAt?: string;
    [k: string]: unknown;
  }>;
  [k: string]: unknown;
}

/** Response shape for POST /notifications/push-subscribe. */
export interface PushSubscribeResponse {
  ok?: boolean;
  id?: string;
  subscriptionId?: string;
  [k: string]: unknown;
}

/** Response shape for POST /notifications/push-unsubscribe. */
export interface PushUnsubscribeResponse {
  ok?: boolean;
  removed?: number;
  [k: string]: unknown;
}

/** City — actual shape from /public/cities */
export interface City {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  regionAr?: string;
  regionEn?: string;
  zoneCode?: string;
  zoneNameAr?: string;
  zoneNameEn?: string;
  active?: boolean;
  [k: string]: unknown;
}

/** Carrier — actual shape from /public/carriers/active */
export interface Carrier {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  apiMode?: "API" | "MANUAL" | "MOCK" | string;
  codSupported?: boolean;
  capabilities?: string[];
  logoUrl?: string | null;
  services?: CarrierService[];
  customFields?: CarrierCustomField[];
  active?: boolean;
  [k: string]: unknown;
}

export interface CarrierService {
  code?: string;
  name?: string;
  nameAr?: string;
  domestic?: boolean;
  international?: boolean;
  [k: string]: unknown;
}

export interface TrackingEvent {
  status?: ShipmentStatus;
  description?: string;
  descriptionAr?: string;
  message?: string;
  messageAr?: string;
  location?: string;
  city?: string;
  timestamp?: string;
  occurredAt?: string;
  createdAt?: string;
  [k: string]: unknown;
}

export interface TrackingResult {
  trackingNumber?: string;
  status?: ShipmentStatus;
  carrier?: string;
  carrierName?: string;
  carrierNameAr?: string;
  estimatedDelivery?: string;
  estimatedDeliveryAr?: string;
  events?: TrackingEvent[];
  history?: TrackingEvent[];
  timeline?: TrackingEvent[];
  origin?: string;
  originCity?: string;
  destination?: string;
  destinationCity?: string;
  receiverName?: string;
  createdAt?: string;
  [k: string]: unknown;
}

/** Helper: convert halalas to SAR */
export function halToSar(hal: number | undefined | null): number {
  if (!hal || typeof hal !== "number") return 0;
  return hal / 100;
}

/** Helper: convert SAR to halalas */
export function sarToHal(sar: number | undefined | null): number {
  if (!sar || typeof sar !== "number") return 0;
  return Math.round(sar * 100);
}
