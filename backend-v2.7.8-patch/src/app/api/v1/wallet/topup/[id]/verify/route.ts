// POST /api/v1/wallet/topup/[id]/verify — v2.7.8
// Server-side payment verification: asks Moyasar (with the SECRET key,
// server-side only) whether the intent's payment was paid, then credits
// the wallet idempotently. Lets the frontend reconcile a topup after the
// 3DS redirect / inline completion even when the webhook is unreachable.
import { NextRequest } from 'next/server';
import { requireMerchant } from '@/lib/auth/guards';
import { verifyIntentTopup } from '@/lib/services/payment-intent.service';
import { toErrorResponse } from '@/lib/errors';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  try {
    const ctx = await requireMerchant(req);
    const { id } = await params;
    const result = await verifyIntentTopup(ctx.userId, id);
    return Response.json(result, { status: 200 });
  } catch (err) {
    return toErrorResponse(err);
  }
}
