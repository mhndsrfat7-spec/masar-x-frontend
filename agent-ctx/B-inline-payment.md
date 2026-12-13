# Task B — Inline Payment (Moyasar Payment Intent V3) — WalletPage

**Agent:** B (inline payment) | **File touched:** `src/components/pages/WalletPage.tsx` ONLY (1777 lines after change) | **Date:** current session

## 1. What was replaced exactly

### Removed (old hosted-checkout flow)
- `walletApi.topup(...)` real-mode call + `checkoutUrl`/`paymentUrl` extraction + URL validation + `window.location.assign(checkoutUrl)` full-page redirect to Moyasar hosted checkout.
- Old `"input" | "paying"` paymentStep machine and its "paying" UI block (spinner + "جارٍ إنشاء عملية الشحن الآمنة...").
- `stc_pay` and `paypal` card sub-method options (the disabled "قريباً" buttons), their guard toast, and the `Smartphone` icon import + `t("common.comingSoon")` usage.

### Added (inline Payment Intent flow)
- **State machine** `paymentStep`: `"amount" | "creating" | "form" | "processing" | "done" | "pending" | "failed"`.
- **`startInlinePayment()`**: builds a NEW `TopupIntentRequest` object per call (`{ amountHal, method: "MOYASAR_CARD" | "MOYASAR_APPLE_PAY" (from cardMethod), saveCard: false }`) → `walletApi.topupIntent(token, req)` → POST /wallet/topup/intent. Each call = new body object = new Idempotency-Key (apiClient WeakMap behavior) → retry can never resurrect an old intent.
  - Response is runtime-normalized (topupId / paymentIntentId / clientSecret / amountHal / currency / expiresAt) and stored in `intent` state (`InlineIntent = TopupIntentResult & { attempt }`; attempt forces a fresh SDK mount on retry).
  - `sessionStorage["masarx:pending-wallet-topup"] = topupId` is set at intent creation (same key the existing 3DS-return page-load poller reads).
- **Module-level Moyasar infra** (top of file): `MoyasarInlineConfig`/`MoyasarSdk` minimal typings, `declare global Window { moyasar?; Moyasar? }`, `loadMoyasarSdk()` — injects `<script src="/moyasar.min.js">` ONCE (self-hosted, verified served 200 @252KB), `MOYASAR_PUBLISHABLE_KEY` from `process.env.NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY`, and status buckets `TOPUP_PAID_STATUSES` / `TOPUP_FAILED_STATUSES`.

## 2. Where the form is mounted (exact tested structure)
`useEffect` keyed `[paymentStep, intent]`, active only when `paymentStep === "form"`:
1. `await loadMoyasarSdk()` (failure → failed screen with notice).
2. Guard missing publishable key → failed screen.
3. `wrapper.innerHTML = ""` then a real `<div>` is created dynamically and appended into `<div ref={moyasarFormRef} dir="rtl">` inside the topup Dialog.
4. `requestAnimationFrame(...)` → `sdk.init({ element: formDiv, amount: intent.amountHal, currency: "SAR", description: "شحن محفظة مسار إكس #{topupId[-8:]}", use_payment_intent: true, payment_intent: { id, client_secret }, publishable_api_key, callback_url: window.location.origin, methods: ["creditcard","applepay"], apple_pay: { country: "SA", label: "Masar X Wallet Topup" }, language: "ar", country: "SA", save_card: false, on_completed, on_failure })` — the proven sandbox config, verbatim structure.
5. Cleanup: `cancelled = true; wrapper.innerHTML = ""` (unmount SDK form on step change / dialog close / unmount).
- `on_completed` → `finalizeTopupRef.current(topupId)` via latest-ref (no re-mount loops; also fires if dialog was closed → background reconciliation + toast + reload).
- `on_failure` → failed screen; surfaces `payment.source.message` (decline reason only — no card data, no secrets logged).

## 3. Handling the missing verify endpoint
`finalizeTopup(topupId)`:
1. Cancels any previous loop (ref-held `{ cancelled, timer }` controller; also cancelled on page unmount).
2. `walletApi.topupVerify(token, id)` → POST /wallet/topup/{id}/verify.
   - PAID/COMPLETED/APPROVED/SUCCESS → `done` + removeItem(sessionStorage) + toast + `reload()` (balance + transactions refresh).
   - FAILED/REJECTED/CANCELLED/CANCELED/EXPIRED → `failed` + removeItem.
   - PENDING/unknown → fall through to polling.
   - **Any throw (404 not deployed / network)** → silently fall through to polling (no user-facing error).
3. Polling: `walletApi.topupStatus(token, id)` every **3s**, max **30 attempts**; same terminal buckets; transient errors swallowed.
4. Timeout while still PENDING → `pending` screen (`paymentPendingTitle`/`paymentPendingBody`), toast.info, `reload()` called anyway (money left the card), sessionStorage key KEPT so a later WalletPage remount re-reconciles via the existing page-load poller.

## 4. Other behaviors
- **Dialog close:** resets to `amount` step + clears intent/notice EXCEPT while `processing` (background loop keeps running, toasts result, refreshes balance).
- **Retry button** (`retryPaymentBtn`, footer, shown on failed screen) → `startInlinePayment()` → brand-new intent.
- **UI/UX (mobile-first):** DialogContent now `h-[94dvh] max-w-none flex flex-col` on mobile (near-fullscreen) with fixed header/footer and scrollable `min-h-0 flex-1` body; `sm:h-auto sm:max-w-lg` restores centered dialog on desktop; `pb-[max(1rem,env(safe-area-inset-bottom))]` for iOS safe area. Lock icon + `secureNote` ("دفع آمن ومشفّر عبر بوابة ميسر") on amount/form/success panels; prominent `amountSummaryLabel` row on amount step AND form/processing/done/pending panels; `minTopupHint` under quick amounts; 44px (`min-h-11`) touch targets on method buttons; clear loading states (creating spinner, SDK-loading placeholder, processing spinner with "don't close" note).
- **Demo mode preserved:** still simulated via `walletApi.topup` + reload + toast + close.
- **Untouched (verified):** bank-transfer topup (instructions load, saved-account select, reference, password modal), withdraw flow + password gate, transactions history + filters + pagination + CSV export (31-day rule), saved bank accounts card, SummaryCards, and the existing 3DS-return polling effect on page load (it still reads the same sessionStorage key we set at intent creation).
- i18n keys used: `inlinePayTitle, inlinePayDesc, secureNote, processingPayment, paymentSuccessTitle/Body, paymentFailedTitle/Body, paymentPendingTitle/Body, payNowBtn, payingBtn, retryPaymentBtn, amountSummaryLabel, minTopupHint` (+ existing keys). Hardcoded strings only for a few locale-conditional fallback notices, matching the file's established pattern.
- **Security:** no console.log of clientSecret (comment-marked "never logged"), no card data in state (SDK iframes own the fields), publishable key only (never a secret key client-side).

## 5. Verification results
- `bun run lint`: WalletPage.tsx → **0 problems** (remaining project errors are all pre-existing in `public/moyasar.min.js`, the vendored minified SDK — untouched).
- `npx tsc --noEmit`: **0 errors** mentioning WalletPage (only pre-existing `skills/image-edit/...` error remains, untouched).
- Dev server (port 3000, untouched): `GET /` → HTTP 200; `GET /moyasar.min.js` → 200 (252240 bytes); `POST /api/proxy/api/v1/wallet/topup/intent` → 401 AUTH_UNAUTHORIZED without token (routing OK; with token it was pre-verified to return 201 + `pi_secret_...`).

## Notes for other agents
- I did NOT touch any other file (no i18n/types/services/endpoints/pages) — those were pre-staged and consumed as-is.
- The topup Dialog is shared by card + bank-transfer flows; bank-transfer UX benefits from the same mobile near-fullscreen dialog.
- `window.moyasar` global is typed via `declare global` inside WalletPage.tsx only.
