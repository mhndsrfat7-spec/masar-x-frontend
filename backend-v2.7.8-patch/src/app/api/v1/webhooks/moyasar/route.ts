// ════════════════════════════════════════════════════════════════
// /api/v1/webhooks/moyasar — Moyasar payment webhook.
//   POST → verify MOYASAR_WEBHOOK_SECRET (header or basic auth),
//          find TopUpOrder by moyasarPaymentId, if paid → credit
//          wallet via applyWalletTx (idempotent), return 200.
// Spec §13.5 + v2.3 WhatsApp Top-Up Resume Hook.
// ════════════════════════════════════════════════════════════════

import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { verifyHmac } from '@/lib/crypto';
import { topupRepository } from '@/lib/repositories/topup.repo';
import { applyWalletTx } from '@/lib/services/wallet.service';
import { notifyWhatsappTopupApproved } from '@/lib/services/whatsapp-bot.service';
// v2.7.5: notify finance staff the moment an electronic (card) payment credits
// a wallet, so instant card settlements are visible in the admin bell feed.
import { notifyStaff, dispatchUserNotification } from '@/lib/services/notification.service';
// v2.7.5: persist the reusable card token when the merchant opted-in to saving
// the card (save_card: true) on this payment.
import { savePaymentMethodFromMoyasar } from '@/lib/services/saved-payment-method.service';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// v2.7.7: the wallet currency is SAR-only (matches Wallet.currency default and
// every Moyasar call). Used for the amount/currency verification before credit.
const MOYASAR_CURRENCY = 'SAR';

export async function POST(req: NextRequest) {
  const rawBody = await req.text();
  const webhookSecret = process.env.MOYASAR_WEBHOOK_SECRET;

  // Verify: Moyasar sends `X-Moyasar-Webhook-Signature` (HMAC SHA-256 hex).
  // v2.0.3 — fail-closed in production: if MOYASAR_WEBHOOK_SECRET is missing
  // in `production`, treat the signature as INVALID so an unsigned webhook is
  // rejected rather than silently accepted. Outside production (dev/test) we
  // stay permissive so local flows keep working without a configured secret.
  let signatureValid = process.env.NODE_ENV !== 'production';
  if (webhookSecret) {
    const sig = req.headers.get('x-moyasar-webhook-signature') ?? '';
    signatureValid = verifyHmac(webhookSecret, rawBody, sig);
  }

  if (!signatureValid) {
    console.warn('[moyasar.webhook] invalid signature — skipping');
    await recordEvent('moyasar', '', rawBody, false, 'invalid signature');
    return NextResponse.json({ status: 'ignored' }, { status: 200 });
  }

  let payload: MoyasarWebhookPayload;
  try {
    payload = JSON.parse(rawBody) as MoyasarWebhookPayload;
  } catch {
    console.error('[moyasar.webhook] JSON parse failed');
    return NextResponse.json({ status: 'bad_json' }, { status: 200 });
  }

  // v2.7.6 FIX (Gap A): Moyasar wraps the payment inside `data`:
  //   { type: 'payment_paid', data: { id, status, source, metadata, ... } }
  // Legacy/test payloads may send the payment flat. Unwrap `data` in place so
  // every downstream `payload.X` reference works without touching them.
  {
    const wrapper = payload as unknown as { data?: MoyasarWebhookPayload };
    if (wrapper.data !== null && typeof wrapper.data === 'object') {
      payload = wrapper.data;
    }
  }

  const paymentId = payload.id;
  if (!paymentId) {
    return NextResponse.json({ status: 'no_payment_id' }, { status: 200 });
  }

  // v2.7.7 (Payment Intent V3): find the topup by the payment id first. For
  // the legacy Hosted-Checkout flow the topup already carries moyasarPaymentId
  // (set at /payments creation). For the new Payment Intent flow the topup is
  // created from the INTENT id — the payment id arrives here for the FIRST time
  // — so findByMoyasarPaymentId misses and we fall back to the `topupId` we
  // embedded in the intent's metadata at creation. The signature is already
  // verified above, so metadata is trusted.
  let topup = await topupRepository.findByMoyasarPaymentId(paymentId);
  if (!topup) {
    const metaTopupId = readMetaTopupId(payload.metadata);
    if (metaTopupId) {
      topup = await topupRepository.findById(metaTopupId);
    }
  }
  if (!topup) {
    console.warn(`[moyasar.webhook] no topup for paymentId=${paymentId}`);
    await recordEvent('moyasar', paymentId, rawBody, true, 'topup not found');
    return NextResponse.json({ status: 'no_topup' }, { status: 200 });
  }

  // v2.7.7: link the payment id back onto intent-flow topups (they had it null
  // at creation). Non-fatal on failure — the credit below is gated by the
  // idempotent applyWalletTx, and a webhook retry will then find it directly.
  if (!topup.moyasarPaymentId) {
    try {
      await topupRepository.update(topup.id, { moyasarPaymentId: paymentId });
      topup = { ...topup, moyasarPaymentId: paymentId };
    } catch {
      /* non-fatal — continue to credit */
    }
  }

  // Idempotency: if already PAID, no-op.
  if (topup.status === 'PAID') {
    await recordEvent('moyasar', paymentId, rawBody, true, 'already paid', { merchantId: topup.userId });
    return NextResponse.json({ status: 'already_paid' }, { status: 200 });
  }

  // If status=paid → credit wallet.
  if (payload.status === 'paid') {
    // v2.7.7: verify amount + currency match the topup BEFORE crediting. A
    // mismatch (tampering, mis-routing, or a Moyasar config drift) must never
    // credit the wallet. Mark FAILED, record the event, and return without
    // crediting. The credit itself stays idempotent via applyWalletTx below.
    const payloadCurrency = String(payload.currency ?? '').toUpperCase();
    if (payload.amount !== topup.amountHal || payloadCurrency !== MOYASAR_CURRENCY) {
      console.warn(
        `[moyasar.webhook] amount/currency mismatch for topup ${topup.id}: ` +
          `payload ${payload.amount} ${payloadCurrency} vs topup ${topup.amountHal} ${MOYASAR_CURRENCY}`,
      );
      await topupRepository.update(topup.id, { status: 'FAILED' });
      await recordEvent(
        'moyasar',
        paymentId,
        rawBody,
        true,
        `amount_mismatch: payload ${payload.amount} ${payloadCurrency} vs topup ${topup.amountHal} ${MOYASAR_CURRENCY}`,
        { merchantId: topup.userId },
      );
      return NextResponse.json({ status: 'amount_mismatch' }, { status: 200 });
    }

    const walletTxIdempotencyKey = `TOPUP:${topup.id}`;
    try {
      const result = await applyWalletTx({
        walletId: topup.walletId,
        type: 'TOPUP',
        amountHal: topup.amountHal,
        idempotencyKey: walletTxIdempotencyKey,
        descriptionAr: 'شحن رصيد (Moyasar webhook)',
        descriptionEn: 'Wallet topup via Moyasar webhook',
        reference: topup.id,
      });
      await topupRepository.update(topup.id, {
        status: 'PAID',
        confirmedAt: new Date(),
        walletTxId: result.transactionId,
      });
      console.log(
        `[moyasar.webhook] topup ${topup.id} credited ${topup.amountHal} hal → balance ${result.balanceAfterHal}`,
      );
      await recordEvent('moyasar', paymentId, rawBody, true, `paid → ${result.transactionId}`, { merchantId: topup.userId });

      // v2.3 WhatsApp Bot Hook: notify merchant on WhatsApp & offer 1-tap shipment confirmation if a draft is pending
      void notifyWhatsappTopupApproved(topup.userId, result.balanceAfterHal).catch(() => undefined);

      // v2.7.6 FIX (merchant gap): the merchant previously received NO in-app
      // notification when a Moyasar card payment credited their wallet — only
      // WhatsApp + the staff bell. The customer app therefore never showed
      // «تم شحن محفظتك…». Fire the same WALLET_TOPUP_APPROVED notification the
      // legacy bank-transfer approve path sends (fire-and-forget).
      void dispatchUserNotification({
        userId: topup.userId,
        type: 'WALLET_TOPUP_APPROVED',
        titleAr: 'تم شحن محفظتك في مسار إكس',
        titleEn: 'Your MasarX wallet has been topped up',
        bodyAr: `تم شحن محفظتك بمبلغ ${(topup.amountHal / 100).toFixed(2)} ريال عبر بطاقة مدى/فيزا. رصيدك الحالي ${(result.balanceAfterHal / 100).toFixed(2)} ريال.`,
        bodyEn: `Your wallet has been topped up with ${(topup.amountHal / 100).toFixed(2)} SAR by card. Current balance ${(result.balanceAfterHal / 100).toFixed(2)} SAR.`,
        url: '/wallet',
        payload: {
          topupId: topup.id,
          paymentId,
          amountHal: topup.amountHal,
          method: 'MOYASAR_CARD',
          balanceAfterHal: result.balanceAfterHal,
        },
      }).catch(() => undefined);

      // v2.7.5: notify finance staff that an instant electronic (card) topup
      // just credited a merchant wallet. Fire-and-forget so a notification
      // failure can never block or retry the webhook (we always return 200).
      // v2.7.6: include the card brand + last4 (masked) so finance can see
      // WHICH card paid without leaving the bell feed (per platform owner's
      // requirement: «يظهر رقم البطاقة والمبلغ»).
      void notifyStaff({
        type: 'TOPUP_COMPLETED',
        entityId: topup.id,
        titleAr: 'تم شحن محفظة (دفع إلكتروني)',
        titleEn: 'Wallet topped up (card)',
        bodyAr: `تم شحن محفظة التاجر بمبلغ ${(topup.amountHal / 100).toFixed(2)} ريال عبر Moyasar${payload.source?.number ? ` (بطاقة ${payload.source.company ?? ''} منتهية بـ ${payload.source.number.replace(/\D/g, '').slice(-4)})` : ''}`,
        bodyEn: `Merchant wallet topped up ${(topup.amountHal / 100).toFixed(2)} SAR via Moyasar${payload.source?.number ? ` (card ${payload.source.company ?? ''} •••• ${payload.source.number.replace(/\D/g, '').slice(-4)})` : ''}`,
        payload: {
          topupId: topup.id,
          paymentId,
          amountHal: topup.amountHal,
          method: 'MOYASAR_CARD',
          balanceAfterHal: result.balanceAfterHal,
          cardBrand: payload.source?.company ?? null,
          cardLast4: payload.source?.number ? payload.source.number.replace(/\D/g, '').slice(-4) : null,
        },
      }).catch(() => undefined);

      // v2.7.5: if the merchant opted-in (metadata.saveCard === 'true') and
      // Moyasar returned a reusable token, persist it for 1-click pay. last4 is
      // extracted from the masked PAN; brand from source.company. Fire-and-
      // forget: a save failure must never block the webhook (we always 200).
      const token = payload.source?.token;
      const saveCardOptIn = String(payload.metadata?.saveCard ?? '') === 'true';
      if (token && saveCardOptIn) {
        const masked = payload.source?.number ?? '';
        const last4 = masked.replace(/\D/g, '').slice(-4) || '0000';
        const brand = payload.source?.company ?? 'unknown';
        void savePaymentMethodFromMoyasar({
          userId: topup.userId,
          moyasarToken: token,
          brand,
          last4,
          holderName: payload.source?.name ?? null,
        }).catch((e) =>
          console.error(
            '[moyasar.webhook] save card token failed:',
            e instanceof Error ? e.message : e,
          ),
        );
      }
    } catch (err) {
      console.error('[moyasar.webhook] credit failed:', err instanceof Error ? err.message : err);
      await recordEvent(
        'moyasar',
        paymentId,
        rawBody,
        true,
        `error: ${err instanceof Error ? err.message : 'unknown'}`,
        { merchantId: topup.userId },
      );
    }
  } else {
    // Update topup status to FAILED for non-paid statuses.
    await topupRepository.update(topup.id, { status: 'FAILED' });
    await recordEvent('moyasar', paymentId, rawBody, true, `status=${payload.status}`, { merchantId: topup.userId });
  }

  return NextResponse.json({ status: 'ok' }, { status: 200 });
}

/**
 * v2.7.7: safely read the `topupId` we embedded in the Payment Intent's
 * metadata at creation (payment-intent.service.ts). Returns '' when absent or
 * malformed so the webhook fallback lookup no-ops. The webhook signature is
 * verified before this is called, so the metadata is trusted — the validation
 * here is purely defensive against a malformed payload shape.
 */
function readMetaTopupId(metadata: Record<string, unknown> | undefined): string {
  if (!metadata) return '';
  const raw = metadata.topupId;
  if (typeof raw !== 'string' || !raw) return '';
  // Accept plausibly-shaped ids only (cuid / uuid / alnum-dash), 8–80 chars.
  if (!/^[\w-]{8,80}$/.test(raw)) return '';
  return raw;
}

interface MoyasarWebhookPayload {
  id: string;
  status: string; // 'paid' | 'failed' | 'initiated' | ...
  amount: number;
  currency: string;
  // v2.7.5: source.token is the reusable card token returned when the payment
  // was created with `save_card: true`. `company` is the card network, `number`
  // is the masked PAN ("XXXX XXXX XXXX 4242"). Used to persist a saved method.
  source?: {
    type?: string;
    message?: string;
    token?: string; // "token_…" — reusable (only when save_card was true)
    company?: string; // visa | master | mada | amex | unionpay
    number?: string; // masked PAN
    name?: string;
  };
  metadata?: Record<string, unknown>;
}

async function recordEvent(
  provider: string,
  eventId: string,
  payload: string,
  signatureValid: boolean,
  error: string,
  // v2.1.2 FIX (verification critical #5): denormalize merchantId onto the
  // WebhookEvent row so integration.service.webhookOwnerFilter can match via
  // an indexed equality instead of a 15,001-clause string_contains scan.
  opts?: { merchantId?: string | null },
): Promise<void> {
  try {
    let payloadJson: unknown = null;
    try {
      payloadJson = JSON.parse(payload);
    } catch {
      payloadJson = payload.slice(0, 1000);
    }
    // v2.7.6 FIX: WebhookEvent.eventId is globally UNIQUE and Moyasar retries
    // the same webhook (same payment id) multiple times — each retry previously
    // hit P2002 inside create() and logged an error. Upsert instead: one audit
    // row per payment, refreshed with the latest state (status/error/time).
    if (eventId) {
      await db.webhookEvent.upsert({
        where: { eventId },
        create: {
          provider,
          eventId,
          payload: payloadJson as never,
          signatureValid,
          status: signatureValid ? 'PROCESSED' : 'IGNORED',
          error: signatureValid ? error : 'invalid signature',
          processedAt: new Date(),
          merchantId: opts?.merchantId ?? null,
        },
        update: {
          payload: payloadJson as never,
          signatureValid,
          status: signatureValid ? 'PROCESSED' : 'IGNORED',
          error: signatureValid ? error : 'invalid signature',
          processedAt: new Date(),
          ...(opts?.merchantId ? { merchantId: opts.merchantId } : {}),
        },
      });
      return;
    }
    await db.webhookEvent.create({
      data: {
        provider,
        eventId: eventId || null,
        payload: payloadJson as never,
        signatureValid,
        status: signatureValid ? 'PROCESSED' : 'IGNORED',
        error: signatureValid ? error : 'invalid signature',
        processedAt: new Date(),
        merchantId: opts?.merchantId ?? null,
      },
    });
  } catch (err) {
    console.error('[moyasar.webhook] recordEvent failed:', err instanceof Error ? err.message : err);
  }
}
