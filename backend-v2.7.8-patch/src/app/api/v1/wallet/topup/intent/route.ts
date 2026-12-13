// ════════════════════════════════════════════════════════════════
// POST /api/v1/wallet/topup/intent — v2.7.7 (Payment Intent V3)
//
// Creates a Moyasar Payment Intent for a wallet top-up and returns the
// single-use `client_secret` that Frontend V3 fulfills via the Moyasar SDK.
//
// Response 201 (Frontend V3 contract):
//   { topupId, paymentIntentId, clientSecret, amountHal, currency, expiresAt }
//
// The intent is created server-side with amount + currency only (NO card data).
// `client_secret` is the only secret that reaches the frontend; MOYASAR_SECRET_KEY
// never leaves the backend. Requires an Idempotency-Key header (>= 8 chars) so a
// retried request returns the SAME intent instead of creating a duplicate.
//
// Body (reuses the canonical TopupSchema — accepts both the backend enum
// { amountHal, method: "MOYASAR_CARD"|"MOYASAR_APPLE_PAY", saveCard? } and the
// frontend shape { amount, paymentMethod: "card"|"apple_pay", saveCard? }):
//   { amountHal: 50000, currency: "SAR", method: "MOYASAR_CARD", saveCard: true }
// ════════════════════════════════════════════════════════════════

import { NextRequest } from 'next/server';
import { requireMerchant, requireIdempotencyKey } from '@/lib/auth/guards';
import { TopupSchema, parseOrFail } from '@/dto';
import { createPaymentIntentTopup } from '@/lib/services/payment-intent.service';
import { toErrorResponse } from '@/lib/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest) {
  try {
    const ctx = await requireMerchant(req);
    const idempotencyKey = requireIdempotencyKey(req);
    const input = parseOrFail(TopupSchema, await req.json());
    const result = await createPaymentIntentTopup(ctx.userId, input, idempotencyKey);
    return Response.json(result, { status: 201 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
