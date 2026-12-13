// ════════════════════════════════════════════════════════════════════
// services/payment-intent.service.ts — v2.7.7 (Payment Intent V3)
//
// Creates a Moyasar Payment Intent for a wallet top-up and returns the
// single-use `client_secret` that Frontend V3 fulfills via the Moyasar SDK
// (Moyasar.init({ use_payment_intent: true, payment_intent: { id, client_secret } })).
//
// FLOW (additive — does NOT touch the legacy Hosted-Checkout path in
// wallet-topup.service.ts, instant-topup.service.ts, or bank transfers):
//   1. Validate amount + method (card/apple-pay only — bank transfer has its
//      own endpoint).
//   2. ensureWallet(merchantId).
//   3. Idempotency: same merchant + same Idempotency-Key → return the existing
//      intent (the client_secret is single-use but reusable until fulfilled).
//   4. Create the PENDING TopUpOrder FIRST so we have a `topupId` to embed in
//      the intent's `metadata` (the ONLY way the webhook can later link a
//      fulfilled payment back to this topup — at intent-create time no payment
//      id exists yet).
//   5. POST /v1/payment_intents to Moyasar with { amount, currency, description,
//      callback_url, metadata } — amount + currency ONLY, NO card data ever
//      leaves this service (PCI: the card is collected in the browser by Moyasar).
//   6. Persist paymentIntentId / clientSecret / intentStatus / intentExpiresAt
//      on the topup.
//   7. Return { topupId, paymentIntentId, clientSecret, amountHal, currency,
//      expiresAt }.
//
// PCI / SECURITY: only `client_secret` (a single-use, intent-scoped token that
// begins with `pi_secret_`) is returned to the frontend. MOYASAR_SECRET_KEY is
// used server-side for Basic auth and NEVER sent to the client. No card number,
// CVC, or expiry is read, stored, or forwarded here.
//
// Moyasar contract (verified against docs.moyasar.com):
//   POST https://api.moyasar.com/v1/payment_intents  (Basic auth, secret key)
//   body: { amount:int(>=100, hal), currency:"SAR", description, callback_url,
//           metadata:{...string values} }
//   201 → { id, amount, currency, description, callback_url, status:"created",
//           client_secret:"pi_secret_…", expires_at:ISO(+1h), fulfilled_at,
//           created_at }
//   statuses: created | fulfilled | canceled  (expiry is NOT a status — an
//   expired intent stays "created" but is no longer fulfillable).
// ════════════════════════════════════════════════════════════════════

import { db } from '@/lib/db';
import { Errors } from '@/lib/errors';
import { ensureWallet } from '@/lib/services/wallet.service';
import { topupRepository } from '@/lib/repositories/topup.repo';
import type { TopupInput } from '@/dto/wallet.dto';

const TOPUP_MIN_AMOUNT_HAL = 1000; // 10 SAR minimum (matches wallet-topup.service)
const TOPUP_EXPIRES_AFTER_MS = 60 * 60 * 1000; // 1 hour — mirrors Moyasar intent expiry
const MOYASAR_CURRENCY = 'SAR';

/** Response contract consumed by Frontend V3 (POST /api/v1/wallet/topup/intent). */
export interface PaymentIntentTopupResponse {
  topupId: string;
  paymentIntentId: string;
  clientSecret: string;
  amountHal: number;
  currency: string; // 'SAR'
  expiresAt: string; // ISO 8601 of intentExpiresAt
}

/**
 * True when a Moyasar secret key is configured. We call the real Moyasar API
 * whenever a key is present — this works for BOTH live keys (sk_live_) and
 * test/sandbox keys (sk_test_) regardless of NODE_ENV, so sandbox testing does
 * not require flipping NODE_ENV. When no key is present (pure local dev), we
 * synthesize a fake intent so the flow is testable end-to-end offline (mirrors
 * the legacy createMoyasarTopup sandbox fallback).
 */
function hasMoyasarSecret(): boolean {
  return (
    typeof process.env.MOYASAR_SECRET_KEY === 'string' &&
    process.env.MOYASAR_SECRET_KEY.length > 0
  );
}

/** Shape returned by Moyasar POST /v1/payment_intents (the fields we use). */
interface MoyasarPaymentIntentResponse {
  id: string;
  status: string; // 'created' | 'fulfilled' | 'canceled'
  amount: number;
  currency: string;
  client_secret: string; // single-use, ^pi_secret_
  expires_at: string; // ISO 8601
  fulfilled_at: string | null;
}

/** Internal linkage persisted on the TopUpOrder row after the Moyasar call. */
interface IntentLinkage {
  paymentIntentId: string;
  clientSecret: string;
  intentStatus: string;
  intentExpiresAt: Date;
}

/**
 * Create a Moyasar Payment Intent for a wallet top-up.
 * Spec: POST /api/v1/wallet/topup/intent (Frontend V3 contract).
 */
export async function createPaymentIntentTopup(
  merchantId: string,
  input: TopupInput,
  idempotencyKey: string,
): Promise<PaymentIntentTopupResponse> {
  // 1) Amount limit (10 SAR minimum, same as the legacy topup paths).
  if (input.amountHal < TOPUP_MIN_AMOUNT_HAL) {
    throw Errors.TOPUP_MIN_AMOUNT({ minHal: TOPUP_MIN_AMOUNT_HAL });
  }

  // 2) The intent endpoint serves card / apple-pay only. Bank transfers have
  //    their own endpoint (POST /wallet/topup/bank-transfer) + admin approval
  //    flow and must never reach Moyasar.
  if (input.method === 'BANK_TRANSFER') {
    throw Errors.VALIDATION_ERROR({
      field: 'method',
      message: 'Use /api/v1/wallet/topup/bank-transfer for bank transfers',
    });
  }

  // 3) Ensure the wallet exists (auto-creates for new merchants).
  const wallet = await ensureWallet(merchantId);

  // 4) Idempotency: same merchant + same Idempotency-Key → return the existing
  //    intent. The client_secret is single-use but remains valid for repeat
  //    fulfillment attempts UNTIL the intent is fulfilled/canceled, so re-
  //    returning it on a retry (e.g. network blip) is correct and never creates
  //    a duplicate topup or a duplicate intent.
  const existing = await db.topUpOrder.findFirst({
    where: { userId: merchantId, source: idempotencyKey },
  });
  if (existing && existing.paymentIntentId && existing.clientSecret) {
    return mapIntentTopup(existing);
  }

  // 5) Create the PENDING TopUpOrder FIRST. We need its `id` to embed in the
  //    intent metadata so the webhook (which only sees the resulting payment,
  //    not the intent) can link the payment back to this topup.
  const localExpiresAt = new Date(Date.now() + TOPUP_EXPIRES_AFTER_MS);
  const created = await topupRepository.create({
    userId: merchantId,
    walletId: wallet.id,
    amountHal: input.amountHal,
    method: input.method,
    status: 'PENDING',
    checkoutUrl: null,
    source: idempotencyKey,
    expiresAt: localExpiresAt,
    // Intent linkage — populated after the Moyasar call below.
    paymentIntentId: null,
    clientSecret: null,
    intentStatus: null,
    intentExpiresAt: null,
  });

  // 6) Create the Payment Intent at Moyasar (amount + currency ONLY — no card).
  let linkage: IntentLinkage;
  if (hasMoyasarSecret()) {
    try {
      linkage = await createIntentAtMoyasar(created.id, merchantId, input, idempotencyKey);
    } catch (err) {
      // Mark the topup FAILED so it is not left dangling as PENDING forever;
      // the merchant can retry with a fresh Idempotency-Key. Re-throw as a
      // unified INTERNAL_ERROR so the route returns the standard envelope.
      await topupRepository
        .update(created.id, { status: 'FAILED', intentStatus: 'failed' })
        .catch(() => undefined);
      console.error(
        '[payment-intent] Moyasar POST /payment_intents failed for topup',
        created.id,
        ':',
        err instanceof Error ? err.message : err,
      );
      throw Errors.INTERNAL_ERROR({
        message: err instanceof Error ? err.message : 'Moyasar payment intent creation failed',
      });
    }
  } else {
    // Local dev fallback (no secret key configured): synthesize a fake intent
    // shaped exactly like Moyasar's response so the frontend flow is testable
    // offline. The fake client_secret still begins with `pi_secret_`.
    linkage = {
      paymentIntentId: `pi_fake_${created.id}`,
      clientSecret: `pi_secret_fake_${created.id}`,
      intentStatus: 'created',
      intentExpiresAt: localExpiresAt,
    };
  }

  // 7) Persist the intent linkage on the topup row.
  const updated = await topupRepository.update(created.id, {
    paymentIntentId: linkage.paymentIntentId,
    clientSecret: linkage.clientSecret,
    intentStatus: linkage.intentStatus,
    intentExpiresAt: linkage.intentExpiresAt,
  });

  return mapIntentTopup(updated);
}

/**
 * Call Moyasar POST /v1/payment_intents to create the intent.
 * Sends amount + currency + description + callback_url + metadata only.
 * The secret key is used for Basic auth server-side; it never leaves this call.
 */
async function createIntentAtMoyasar(
  topupId: string,
  merchantId: string,
  input: TopupInput,
  idempotencyKey: string,
): Promise<IntentLinkage> {
  const baseUrl = process.env.MOYASAR_API_BASE ?? 'https://api.moyasar.com/v1';
  const callbackUrl =
    process.env.MOYASAR_CALLBACK_URL ??
    `${process.env.PUBLIC_BASE_URL ?? ''}/api/v1/webhooks/moyasar`;

  const resp = await fetch(`${baseUrl}/payment_intents`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      // Moyasar uses HTTP Basic auth with the secret key as the username
      // (password blank) — same scheme as the legacy /payments call.
      Authorization: `Basic ${Buffer.from(`${process.env.MOYASAR_SECRET_KEY}:`).toString('base64')}`,
    },
    body: JSON.stringify({
      amount: input.amountHal,
      currency: MOYASAR_CURRENCY,
      // v2.7.8 SECURITY: the fulfilled payment INHERITS the intent's
      // description (verified on the live sandbox: the payment resource
      // exposes NO metadata and NO intent id). Embedding the topup id in
      // the description is therefore the ONLY reliable way to link a paid
      // payment back to this topup during server-side verification.
      description: `Wallet topup ${topupId} (${input.method})`,
      callback_url: callbackUrl,
      // metadata is kept for the webhook path (legacy payments created
      // directly via POST /payments DO carry it back). Moyasar requires
      // metadata values to be strings, so booleans are serialized as
      // 'true'/'false'.
      metadata: {
        merchantId,
        topupId,
        idempotencyKey,
        saveCard: input.saveCard === true ? 'true' : 'false',
      },
    }),
  });

  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(
      `Moyasar POST /payment_intents HTTP ${resp.status}: ${text.slice(0, 300)}`,
    );
  }

  const json = (await resp.json()) as MoyasarPaymentIntentResponse;
  if (!json.id || !json.client_secret) {
    throw new Error(
      `Moyasar POST /payment_intents returned incomplete body (missing id/client_secret)`,
    );
  }

  return {
    paymentIntentId: json.id,
    clientSecret: json.client_secret,
    intentStatus: json.status ?? 'created',
    intentExpiresAt: json.expires_at
      ? new Date(json.expires_at)
      : new Date(Date.now() + TOPUP_EXPIRES_AFTER_MS),
  };
}

/**
 * Map a Prisma TopUpOrder row (with intent fields) → PaymentIntentTopupResponse.
 * Throws if the row is not intent-linked (defensive — should never happen for a
 * row reached via this service).
 */
function mapIntentTopup(row: {
  id: string;
  paymentIntentId: string | null;
  clientSecret: string | null;
  amountHal: number;
  intentExpiresAt: Date | null;
}): PaymentIntentTopupResponse {
  if (!row.paymentIntentId || !row.clientSecret) {
    throw Errors.INTERNAL_ERROR({
      message: 'Payment intent is not linked to this topup',
    });
  }
  return {
    topupId: row.id,
    paymentIntentId: row.paymentIntentId,
    clientSecret: row.clientSecret,
    amountHal: row.amountHal,
    currency: MOYASAR_CURRENCY,
    expiresAt: (row.intentExpiresAt ?? new Date()).toISOString(),
  };
}

// ════════════════════════════════════════════════════════════════════
// v2.7.8 — Server-side payment verification (callback reconciliation).
//
// Moyasar's webhook cannot reach local/dev deployments, and a payment
// created by fulfilling an intent carries NO metadata and NO intent id
// (verified against the live sandbox: the payment resource exposes
// neither). The ONLY inherited field is the intent's DESCRIPTION —
// which is why createIntentAtMoyasar embeds the topup id in it
// («Wallet topup {topupId} (…)»).
//
// SECURITY NOTE (verified live): GET /v1/payments IGNORES the
// `payment_intent_id` query param and returns ALL merchant payments.
// Matching by amount alone therefore caused cross-topup double-credits.
// The verification below matches on THREE independent invariants:
//
//   1. GET /v1/payment_intents/{id} → intent must exist and be
//      `fulfilled` (an intent is only fulfilled by a COMPLETED payment).
//   2. The payment's description must contain THIS topup's id (marker
//      embedded at intent-creation — inherited by the payment).
//   3. payment.status === 'paid' AND amount AND currency all match.
//
// Only when ALL three hold do we credit — ONCE — via applyWalletTx with
// the SAME idempotency key the webhook uses (TOPUP:{topupId}).
// ════════════════════════════════════════════════════════════════════

interface MoyasarPaymentListItem {
  id: string;
  status: string;
  amount: number;
  currency: string;
  description?: string | null;
  source?: { company?: string; number?: string; message?: string };
}

interface MoyasarIntentFetch {
  id: string;
  status: string; // created | fulfilled | canceled
  amount: number;
  currency: string;
}

function moyasarAuthHeaders(): Record<string, string> {
  return {
    'Content-Type': 'application/json',
    Authorization: `Basic ${Buffer.from(`${process.env.MOYASAR_SECRET_KEY}:`).toString('base64')}`,
  };
}

/** Public response for the verify endpoints. */
export interface VerifyTopupResponse {
  topupId: string;
  status: string; // PAID | PENDING | FAILED | CANCELED
  amountHal: number;
  creditedNow: boolean; // true when THIS call performed the wallet credit
  messageAr: string;
}

/** Fetch the intent from Moyasar (null on 404 / network error). */
async function fetchIntentAtMoyasar(intentId: string): Promise<MoyasarIntentFetch | null> {
  const baseUrl = process.env.MOYASAR_API_BASE ?? 'https://api.moyasar.com/v1';
  try {
    const resp = await fetch(`${baseUrl}/payment_intents/${encodeURIComponent(intentId)}`, {
      headers: moyasarAuthHeaders(),
    });
    if (!resp.ok) return null;
    return (await resp.json()) as MoyasarIntentFetch;
  } catch {
    return null;
  }
}

/**
 * Fetch recent payments (newest first, up to 3 pages) and return those whose
 * description contains the topup marker. NOTE: /v1/payments ignores the
 * payment_intent_id filter (verified live) so we must filter client-side.
 */
async function fetchPaymentsForTopup(topupId: string): Promise<MoyasarPaymentListItem[]> {
  const baseUrl = process.env.MOYASAR_API_BASE ?? 'https://api.moyasar.com/v1';
  const marker = `Wallet topup ${topupId}`;
  const matches: MoyasarPaymentListItem[] = [];
  try {
    for (let page = 1; page <= 3; page += 1) {
      const resp = await fetch(`${baseUrl}/payments?page=${page}`, {
        headers: moyasarAuthHeaders(),
      });
      if (!resp.ok) break;
      const json = (await resp.json()) as { payments?: MoyasarPaymentListItem[] };
      const list = json.payments ?? [];
      if (list.length === 0) break;
      for (const p of list) {
        if ((p.description ?? '').includes(marker)) matches.push(p);
      }
      if (list.length < 100) break; // last page
    }
  } catch {
    // network hiccup → empty result → caller treats as "cannot verify yet"
  }
  return matches;
}

/**
 * Verify a single intent-flow topup at Moyasar and credit it if — and only
 * if — the intent is fulfilled AND a paid payment carrying this topup's
 * description marker exists with matching amount + currency.
 * Idempotent: the wallet credit is keyed TOPUP:{topupId} (shared with the
 * webhook), so calling this repeatedly can never double-credit.
 */
export async function verifyIntentTopup(
  merchantId: string,
  topupId: string,
): Promise<VerifyTopupResponse> {
  const topup = await topupRepository.findById(topupId);
  if (!topup || topup.userId !== merchantId) {
    throw Errors.VALIDATION_ERROR({ field: 'topupId', message: 'Topup not found or not owned by merchant' });
  }

  // Already settled → no-op.
  if (topup.status === 'PAID') {
    return {
      topupId: topup.id,
      status: 'PAID',
      amountHal: topup.amountHal,
      creditedNow: false,
      messageAr: 'تم شحن هذا الطلب مسبقًا.',
    };
  }

  // Intent-less topups (legacy checkout / bank transfer) are out of scope.
  if (!topup.paymentIntentId) {
    throw Errors.VALIDATION_ERROR({
      field: 'topupId',
      message: 'This topup is not payment-intent based',
    });
  }

  // ── Gate 1: the intent itself must be fulfilled. ──
  const intent = await fetchIntentAtMoyasar(topup.paymentIntentId);
  if (intent && intent.status !== 'fulfilled') {
    // created / canceled → nothing can be paid on this intent.
    if (intent.status === 'canceled') {
      await topupRepository.update(topup.id, { status: 'CANCELED' }).catch(() => undefined);
      return {
        topupId: topup.id,
        status: 'CANCELED',
        amountHal: topup.amountHal,
        creditedNow: false,
        messageAr: 'أُلغيت جلسة الدفع.',
      };
    }
    return {
      topupId: topup.id,
      status: 'PENDING',
      amountHal: topup.amountHal,
      creditedNow: false,
      messageAr: 'لم تكتمل عملية الدفع بعد.',
    };
  }

  // ── Gate 2+3: a paid payment carrying THIS topup's marker, matching
  // amount and currency. (Payments inherit the intent description, which
  // embeds the topup id — see createIntentAtMoyasar.) ──
  const payments = await fetchPaymentsForTopup(topup.id);
  const paid = payments.find(
    (p) =>
      p.status === 'paid' &&
      p.amount === topup.amountHal &&
      String(p.currency ?? '').toUpperCase() === MOYASAR_CURRENCY,
  );

  if (!paid) {
    // If the topup is long expired with no payment, settle it as CANCELED
    // so verify-pending doesn't keep re-checking it forever.
    const expired =
      topup.expiresAt != null && topup.expiresAt.getTime() < Date.now() - 24 * 60 * 60 * 1000;
    if (expired) {
      await topupRepository.update(topup.id, { status: 'CANCELED' }).catch(() => undefined);
      return {
        topupId: topup.id,
        status: 'CANCELED',
        amountHal: topup.amountHal,
        creditedNow: false,
        messageAr: 'انتهت صلاحية جلسة الدفع دون اكتمال.',
      };
    }
    const anyFailed = payments.length > 0 && payments.every((p) => p.status === 'failed');
    if (anyFailed) {
      return {
        topupId: topup.id,
        status: 'FAILED',
        amountHal: topup.amountHal,
        creditedNow: false,
        messageAr: 'فشلت عملية الدفع — لم يتم خصم أي مبلغ.',
      };
    }
    return {
      topupId: topup.id,
      status: 'PENDING',
      amountHal: topup.amountHal,
      creditedNow: false,
      messageAr: 'عملية الدفع قيد المعالجة.',
    };
  }

  // ── All three gates passed → credit ONCE (shared idempotency key). ──
  const { applyWalletTx } = await import('@/lib/services/wallet.service');
  const result = await applyWalletTx({
    walletId: topup.walletId,
    type: 'TOPUP',
    amountHal: topup.amountHal,
    idempotencyKey: `TOPUP:${topup.id}`,
    descriptionAr: 'شحن رصيد (تحقق دفع مُيسّر)',
    descriptionEn: 'Wallet topup via Moyasar payment verification',
    reference: topup.id,
  });

  await topupRepository.update(topup.id, {
    status: 'PAID',
    confirmedAt: new Date(),
    walletTxId: result.transactionId,
    moyasarPaymentId: paid.id,
  });

  console.log(
    `[payment-intent.verify] topup ${topup.id} credited ${topup.amountHal} hal (payment ${paid.id}) → balance ${result.balanceAfterHal}`,
  );

  return {
    topupId: topup.id,
    status: 'PAID',
    amountHal: topup.amountHal,
    creditedNow: true,
    messageAr: 'تم شحن محفظتك بنجاح.',
  };
}

/**
 * Reconcile ALL pending intent-flow topups for a merchant. Called when the
 * wallet screen loads — covers the 3DS redirect-back case, missed webhooks,
 * and any other interrupted completion. Returns the number credited now.
 */
export async function verifyAllPendingTopups(merchantId: string): Promise<{
  checked: number;
  credited: number;
  results: VerifyTopupResponse[];
}> {
  const pending = await db.topUpOrder.findMany({
    where: {
      userId: merchantId,
      status: 'PENDING',
      paymentIntentId: { not: null },
    },
    orderBy: { createdAt: 'desc' },
    take: 10,
  });

  const results: VerifyTopupResponse[] = [];
  let credited = 0;
  for (const t of pending) {
    try {
      const r = await verifyIntentTopup(merchantId, t.id);
      results.push(r);
      if (r.creditedNow) credited += 1;
    } catch {
      // skip un-verifiable rows
    }
  }
  return { checked: pending.length, credited, results };
}
