/**
 * Endpoint helpers — map 1:1 to the OpenAPI spec paths.
 * All paths are RELATIVE to the api/v1 prefix (added by the apiClient).
 */

export const Endpoints = {
  auth: {
    otpRequest: "/auth/otp/request",
    otpVerify: "/auth/otp/verify",
    passwordLogin: "/auth/login",
    forgotPassword: "/auth/forgot-password",
    resetPassword: "/auth/reset-password",
    changePassword: "/auth/change-password",
    refresh: "/auth/refresh",
    logout: "/auth/logout",
    me: "/auth/me",
    locale: "/auth/locale",
    staffLogin: "/auth/staff/login",
    staffLogout: "/auth/staff/logout",
    staffRefresh: "/auth/staff/refresh",
    staffMe: "/auth/staff/me",
    staffChangePassword: "/auth/staff/change-password",
  },
  public: {
    quote: "/public/quote",
    cities: "/public/cities",
    carriersActive: "/public/carriers/active",
    carrierCapabilities: (code: string) =>
      `/public/carriers/${encodeURIComponent(code)}/capabilities`,
    track: (trackingNumber: string) =>
      `/public/track/${encodeURIComponent(trackingNumber)}`,
  },
  shipments: {
    quote: "/shipments/quote",
    list: "/shipments",
    create: "/shipments",
    stats: "/shipments/stats",
    details: (id: string) => `/shipments/${encodeURIComponent(id)}`,
    confirm: (id: string) => `/shipments/${encodeURIComponent(id)}/confirm`,
    label: (id: string) => `/shipments/${encodeURIComponent(id)}/label`,
    labelFile: (id: string) => `/shipments/${encodeURIComponent(id)}/label-file`,
    cancel: (id: string) => `/shipments/${encodeURIComponent(id)}/cancel`,
  },
  // Proposed backend additions documented in BACKEND_HANDOFF_AR.md.
  customers: {
    list: "/customers",
    create: "/customers",
    lookupByCode: "/customers/lookup-by-code",
    details: (id: string) => `/customers/${encodeURIComponent(id)}`,
  },
  // Proposed backend additions: customer weight-dispute lifecycle.
  weightDisputes: {
    list: "/weight-disputes",
    createForShipment: (shipmentId: string) =>
      `/shipments/${encodeURIComponent(shipmentId)}/weight-disputes`,
    details: (id: string) => `/weight-disputes/${encodeURIComponent(id)}`,
    attachments: (id: string) => `/weight-disputes/${encodeURIComponent(id)}/attachments`,
  },
  // Proposed backend additions: admin-only integration health and connection flow.
  integrations: {
    overview: "/integrations",
    events: "/integrations/events",
    eventDetails: (id: string) => `/integrations/events/${encodeURIComponent(id)}`,
    whatsappConnect: "/integrations/whatsapp/connect",
    whatsappDisconnect: "/integrations/whatsapp/disconnect",
  },
  stores: {
    me: "/stores/me",
  },
  wallet: {
    balance: "/wallet",
    transactions: "/wallet/transactions",
    topup: "/wallet/topup",
    topupIntent: "/wallet/topup/intent",
    topupVerify: (id: string) => `/wallet/topup/${encodeURIComponent(id)}/verify`,
    topupStatus: (id: string) => `/wallet/topup/${encodeURIComponent(id)}`,
    topupBankTransfer: "/wallet/topup/bank-transfer",
    topupBankTransferInstructions: "/wallet/topup/bank-transfer/instructions",
    codSummary: "/wallet/cod-summary",
  },
  invoices: {
    list: "/invoices",
    details: (id: string) => `/invoices/${encodeURIComponent(id)}`,
    pdf: (id: string) => `/invoices/${encodeURIComponent(id)}/pdf`,
    print: (id: string) => `/invoices/${encodeURIComponent(id)}/print`,
  },
  notifications: {
    list: "/notifications",
    read: "/notifications/read",
    vapidPublicKey: "/notifications/vapid-public-key",
    pushSubscribe: "/notifications/push-subscribe",
    pushUnsubscribe: "/notifications/push-unsubscribe",
    pushStatus: "/notifications/push-status",
  },
  uploads: {
    presign: "/uploads/presign",
  },
  admin: {
    dashboardKpis: "/admin/dashboard/kpis",
    shipments: "/admin/shipments",
    shipmentDetails: (id: string) => `/admin/shipments/${encodeURIComponent(id)}`,
    shipmentStatus: (id: string) =>
      `/admin/shipments/${encodeURIComponent(id)}/status`,
    shipmentCancel: (id: string) =>
      `/admin/shipments/${encodeURIComponent(id)}/cancel`,
    shipmentAdjustWeight: (id: string) =>
      `/admin/shipments/${encodeURIComponent(id)}/adjust-weight`,
    merchants: "/admin/merchants",
    merchantDetails: (id: string) => `/admin/merchants/${encodeURIComponent(id)}`,
    merchantSuspend: (id: string) =>
      `/admin/merchants/${encodeURIComponent(id)}/suspend`,
    merchantActivate: (id: string) =>
      `/admin/merchants/${encodeURIComponent(id)}/activate`,
    carriers: "/admin/carriers",
    carrierDetails: (id: string) => `/admin/carriers/${encodeURIComponent(id)}`,
    carrierActivate: (id: string) =>
      `/admin/carriers/${encodeURIComponent(id)}/activate`,
    carrierDeactivate: (id: string) =>
      `/admin/carriers/${encodeURIComponent(id)}/deactivate`,
    carrierCapabilities: (id: string) =>
      `/admin/carriers/${encodeURIComponent(id)}/capabilities`,
    carrierApiConfig: (id: string) =>
      `/admin/carriers/${encodeURIComponent(id)}/api-config`,
    carrierTestConnection: (id: string) =>
      `/admin/carriers/${encodeURIComponent(id)}/test-connection`,
    pricingRules: "/admin/pricing-rules",
    pricingRule: (id: string) => `/admin/pricing-rules/${encodeURIComponent(id)}`,
    topups: "/admin/topups",
    topupApprove: (id: string) =>
      `/admin/topups/${encodeURIComponent(id)}/approve`,
    topupReject: (id: string) =>
      `/admin/topups/${encodeURIComponent(id)}/reject`,
    staff: "/admin/staff",
    auditLogs: "/admin/audit-logs",
    auditLog: (id: string) => `/admin/audit-logs/${encodeURIComponent(id)}`,
    settings: "/admin/settings",
    reportsCarrierPerformance: "/admin/reports/carrier-performance",
    reportsWalletNegative: "/admin/reports/wallet-negative",
  },
  webhooks: {
    whatsapp: "/webhooks/whatsapp",
    moyasar: "/webhooks/moyasar",
    carrier: (code: string) => `/webhooks/carriers/${encodeURIComponent(code)}`,
  },
  system: {
    health: "/../health",
    ready: "/../ready",
  },
} as const;
