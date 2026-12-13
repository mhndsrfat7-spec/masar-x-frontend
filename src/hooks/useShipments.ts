"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore, useState } from "react";
import { shipmentsApi } from "@/lib/api/services";
import {
  fetchSwr,
  invalidateSwr,
  isStale,
  readSwr,
  subscribeSwr,
  SwrStaleTime,
} from "@/lib/api/swrCache";
import type { Shipment, ShipmentStats } from "@/types/api";
import { ApiClientError } from "@/lib/api/client";

function unwrapList<T>(
  r: T[] | { data: T[] } | undefined | null
): T[] {
  if (!r) return [];
  if (Array.isArray(r)) return r;
  if (Array.isArray((r as { data?: T[] }).data))
    return (r as { data: T[] }).data;
  return [];
}

/* ============================================================================
 * Shipment + stats normalizers
 *
 * The backend ships nested objects for shipment details/list:
 *   recipient: { name, phone, cityId, cityNameAr, address, shortAddress }
 *   pkg:       { itemsDescription, weightGrams, chargeableGrams, dimensionsCm }
 *   carrier:   { id, code, nameAr }
 *   pricing:   { totalHal, shippingPriceHal, vatHal, codFeeHal }
 *   events:    [{ status, descriptionAr, occurredAt, location }]
 *
 * The UI components (ShipmentsPage, ShipmentDetailsPage, RecentShipments,
 * AwbWaybillModal) all read FLATTENED fields (receiverName, receiverCity,
 * totalHal, carrierNameAr, ev.description, ev.timestamp, ...). Without this
 * normalizer they'd render empty cells in real mode while working in demo.
 *
 * `normalizeShipment` is the single source of truth for the mapping — both the
 * list hook and the details hook run responses through it, so the components
 * stay untouched.
 * ==========================================================================*/

function pickStr(...vals: unknown[]): string {
  for (const v of vals) {
    if (typeof v === "string" && v.length > 0) return v;
    if (typeof v === "number" && Number.isFinite(v)) return String(v);
  }
  return "";
}

function pickNum(...vals: unknown[]): number {
  for (const v of vals) {
    if (typeof v === "number" && Number.isFinite(v)) return v;
  }
  return 0;
}

export function normalizeShipment(s: any): Shipment {
  if (!s || typeof s !== "object") return s;
  const obj = s as Record<string, any>;
  const recipient = (obj.recipient && typeof obj.recipient === "object") ? obj.recipient : {};
  const pkg = (obj.pkg && typeof obj.pkg === "object") ? obj.pkg : {};
  const pricing =
    (obj.pricing && typeof obj.pricing === "object")
      ? obj.pricing
      : (obj.pricingSnapshot && typeof obj.pricingSnapshot === "object")
        ? obj.pricingSnapshot
        : {};
  const carrierObj =
    typeof obj.carrier === "object" && obj.carrier ? obj.carrier : null;
  const rawEvents: any[] = Array.isArray(obj.events)
    ? obj.events
    : Array.isArray(obj.history)
      ? obj.history
      : Array.isArray(obj.timeline)
        ? obj.timeline
        : [];

  const normalizedEvents = rawEvents.map((e: Record<string, any>) => ({
    ...e,
    description:
      e.description ?? e.descriptionAr ?? e.messageAr ?? e.message ?? "",
    location: e.location ?? e.city ?? "",
    timestamp: e.timestamp ?? e.occurredAt ?? e.createdAt ?? "",
  }));

  return {
    ...obj,
    // Receiver — flattened from `recipient`
    receiverName: pickStr(obj.receiverName, recipient.name, obj.recipientName),
    receiverPhone: pickStr(obj.receiverPhone, recipient.phone, obj.recipientPhone),
    receiverCity: pickStr(obj.receiverCity, recipient.cityNameAr, obj.recipientCityNameAr, obj.receiverCityNameAr),
    receiverCityId: pickStr(obj.receiverCityId, recipient.cityId, obj.recipientCityId) || undefined,
    receiverAddress: pickStr(obj.receiverAddress, recipient.address, recipient.shortAddress),
    // Carrier — flattened from `carrier` or `pricing`
    carrierCode: pickStr(obj.carrierCode, carrierObj?.code, pricing.carrierCode),
    carrierNameAr: pickStr(obj.carrierNameAr, carrierObj?.nameAr, pricing.carrierNameAr, obj.carrierCode),
    carrierName: pickStr(obj.carrierName, carrierObj?.nameAr, carrierObj?.nameEn, obj.carrierNameAr),
    carrierId: pickStr(obj.carrierId, carrierObj?.id) || undefined,
    // Pricing — flattened from `pricing` (halalas)
    totalHal: pickNum(obj.totalHal, pricing.totalHal) || undefined,
    shippingPriceHal: pickNum(obj.shippingPriceHal, pricing.shippingPriceHal) || undefined,
    vatHal: pickNum(obj.vatHal, pricing.vatHal) || undefined,
    codFeeHal: pickNum(obj.codFeeHal, pricing.codFeeHal) || undefined,
    codCommissionHal: pickNum(obj.codCommissionHal, pricing.codCommissionHal) || undefined,
    // Package / weight — flattened from `pkg`
    weightGrams: pickNum(obj.weightGrams, pkg.weightGrams, pkg.chargeableGrams) || undefined,
    chargeableGrams: pickNum(obj.chargeableGrams, pkg.chargeableGrams) || undefined,
    events: normalizedEvents,
    history: normalizedEvents,
    timeline: normalizedEvents,
  } as Shipment;
}

function normalizeShipmentList(r: any): Shipment[] {
  return unwrapList<Shipment>(r as Shipment[] | { data: Shipment[] }).map(normalizeShipment);
}

/**
 * The backend's /shipments/stats returns ONLY:
 *   { inTransitCount, returnedCount, deliveredCount30d, walletBalanceHal, codPendingCount }
 *
 * StatsCards expects six buckets (total, inTransit, delivered, pending,
 * totalValueHal, codCollected). We fill the missing buckets by combining the
 * stats response with the live shipments list, so every card shows a real
 * number instead of 0. `total` falls back to the shipments length when the
 * backend doesn't provide it.
 */
function enrichShipmentStats(
  rawStats: ShipmentStats | null | undefined,
  shipments: Shipment[]
): ShipmentStats {
  const s = (rawStats ?? {}) as Record<string, any>;
  const inTransit = pickNum(s.inTransitCount, s.inTransit, s.in_transit);
  const delivered = pickNum(s.deliveredCount30d, s.delivered);
  const returned = pickNum(s.returnedCount, s.returned);
  const pending = pickNum(s.codPendingCount, s.pending);
  // Wallet balance from stats (used by some dashboards); falls back to wallet hook otherwise.
  const walletBalanceHal = pickNum(s.walletBalanceHal);
  const total =
    pickNum(s.total) ||
    shipments.length ||
    (inTransit + delivered + returned);

  // Value + COD collected are derived from the shipments list because the
  // /stats endpoint doesn't return them. These are best-effort aggregates.
  const totalValueHal = shipments.reduce(
    (acc, sh) => acc + pickNum((sh as any).totalHal),
    0
  );
  const codCollectedHal = shipments
    .filter(
      (sh) =>
        (sh.paymentMode === "COD" || sh.paymentMethod === "COD") &&
        String(sh.status).toUpperCase() === "DELIVERED"
    )
    .reduce((acc, sh) => acc + pickNum((sh as any).codAmountHal), 0);

  return {
    ...rawStats,
    total,
    inTransit,
    in_transit: inTransit,
    delivered,
    returned,
    pending,
    codPending: pending,
    totalValueHal: pickNum(s.totalValueHal) || totalValueHal,
    totalValue: pickNum(s.totalValue) || Math.round(totalValueHal / 100),
    codCollected: pickNum(s.codCollected) || Math.round(codCollectedHal / 100),
    codCollectedHal: pickNum(s.codCollectedHal) || codCollectedHal,
    walletBalanceHal,
  } as ShipmentStats;
}

const SHIPMENTS_KEY = (token: string) => `shipments:${token}`;
const SHIPMENT_STATS_KEY = (token: string) => `shipment-stats:${token}`;
const SHIPMENT_DETAILS_KEY = (id: string) => `shipment:${id}`;

export function useShipments(token: string | null) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const listKey = token ? SHIPMENTS_KEY(token) : "";
  const statsKey = token ? SHIPMENT_STATS_KEY(token) : "";

  useSyncExternalStore(
    useCallback(
      (cb) => (listKey ? subscribeSwr(listKey, cb) : () => {}),
      [listKey]
    ),
    () => (listKey ? readSwr<Shipment[]>(listKey) : undefined),
    () => undefined
  );
  useSyncExternalStore(
    useCallback(
      (cb) => (statsKey ? subscribeSwr(statsKey, cb) : () => {}),
      [statsKey]
    ),
    () => (statsKey ? readSwr<ShipmentStats>(statsKey) : undefined),
    () => undefined
  );

  const list = listKey ? readSwr<Shipment[]>(listKey) ?? [] : [];
  const rawStats = statsKey ? readSwr<ShipmentStats>(statsKey) ?? null : null;
  const stats = useMemo(
    () => (rawStats ? enrichShipmentStats(rawStats, list) : null),
    [rawStats, list]
  );

  const reload = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      // Fetch shipments + stats in parallel with dedup. Both responses are
      // normalized before being cached so every downstream component reads the
      // same flattened shape regardless of which backend fields are populated.
      const shipmentsPromise = fetchSwr(
        SHIPMENTS_KEY(token),
        async () => {
          const first = await shipmentsApi.list(token, { page: 1, limit: 5 });
          const firstList = normalizeShipmentList(first);
          const envelope = Array.isArray(first) ? null : first as { meta?: { totalPages?: number }; pagination?: { totalPages?: number } };
          const rawPages = envelope?.meta?.totalPages ?? envelope?.pagination?.totalPages ?? 1;
          const totalPages = typeof rawPages === "number" && Number.isFinite(rawPages)
            ? Math.max(1, Math.floor(rawPages))
            : 1;
          if (totalPages <= 1) return firstList;
          const remainingPages = await Promise.all(
            Array.from({ length: Math.min(totalPages - 1, 49) }, (_, index) =>
              shipmentsApi.list(token, { page: index + 2, limit: 5 })
            )
          );
          return [...firstList, ...remainingPages.flatMap(normalizeShipmentList)];
        },
        SwrStaleTime.LIVE
      );
      const [shipmentsRes, statsRes] = await Promise.allSettled([
        shipmentsPromise,
        fetchSwr(
          SHIPMENT_STATS_KEY(token),
          async () => {
            const fetchedStats = await shipmentsApi.stats(token);
            const shipments =
              (await shipmentsPromise.catch(() => null)) ??
              readSwr<Shipment[]>(SHIPMENTS_KEY(token)) ??
              [];
            return enrichShipmentStats(fetchedStats, shipments);
          },
          SwrStaleTime.LIVE
        ),
      ]);
      if (shipmentsRes.status === "rejected") {
        const e = shipmentsRes.reason;
        setError(e instanceof ApiClientError ? e.message : "fetch_error");
      } else if (statsRes.status === "rejected") {
        // Stats failure is non-fatal for the list — keep showing shipments.
        const e = statsRes.reason;
        console.warn("shipment stats fetch failed:", e);
      }
      setLoading(false);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "fetch_error");
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    if (isStale(SHIPMENTS_KEY(token)) || isStale(SHIPMENT_STATS_KEY(token))) {
      queueMicrotask(() => { void reload(); });
    }
  }, [token, reload]);

  return {
    list,
    stats,
    loading,
    error,
    reload,
    invalidate: () => {
      if (!token) return;
      invalidateSwr(SHIPMENTS_KEY(token));
      invalidateSwr(SHIPMENT_STATS_KEY(token));
    },
  };
}

export function useShipmentDetails(token: string | null, id?: string) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const cacheKey = id && token ? SHIPMENT_DETAILS_KEY(id) : "";
  useSyncExternalStore(
    useCallback(
      (cb) => (cacheKey ? subscribeSwr(cacheKey, cb) : () => {}),
      [cacheKey]
    ),
    () => (cacheKey ? readSwr<Shipment>(cacheKey) : undefined),
    () => undefined
  );

  const item = cacheKey ? readSwr<Shipment>(cacheKey) ?? null : null;

  const reload = useCallback(async () => {
    if (!token || !id) return;
    setLoading(true);
    setError(null);
    try {
      await fetchSwr(
        SHIPMENT_DETAILS_KEY(id),
        async () => {
          const raw = await shipmentsApi.details(token, id);
          // Normalize once at the cache boundary so the details page, the AWB
          // waybill modal, and any future consumer all read the same flat shape
          // without each having to know about `recipient`/`pkg`/`pricing`.
          return normalizeShipment(raw);
        },
        SwrStaleTime.SHORT
      );
      setLoading(false);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "fetch_error");
      setLoading(false);
    }
  }, [token, id]);

  useEffect(() => {
    if (!token || !id) return;
    if (isStale(SHIPMENT_DETAILS_KEY(id))) {
      queueMicrotask(() => { void reload(); });
    }
  }, [token, id, reload]);

  return {
    item,
    loading,
    error,
    reload,
    invalidate: () => id && invalidateSwr(SHIPMENT_DETAILS_KEY(id)),
  };
}
