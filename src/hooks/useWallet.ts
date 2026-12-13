"use client";

import { useCallback, useEffect, useSyncExternalStore, useState } from "react";
import { walletApi } from "@/lib/api/services";
import {
  fetchSwr,
  invalidateSwr,
  isStale,
  readSwr,
  subscribeSwr,
  SwrStaleTime,
} from "@/lib/api/swrCache";
import type { Wallet, WalletTransaction, WalletTransactionPage } from "@/types/api";
import { ApiClientError } from "@/lib/api/client";

function getPageData(r: WalletTransaction[] | WalletTransactionPage | undefined | null) {
  if (Array.isArray(r)) return { data: r, totalPages: 1 };
  const data = Array.isArray(r?.data) ? r.data : [];
  const rawPages = r?.meta?.totalPages ?? r?.pagination?.totalPages;
  const totalPages = typeof rawPages === "number" && Number.isFinite(rawPages)
    ? Math.max(1, Math.floor(rawPages))
    : 1;
  return { data, totalPages };
}

const WALLET_KEY = (token: string) => `wallet:${token}`;
const WALLET_TX_KEY = (token: string) => `wallet-tx:${token}`;

export function useWallet(token: string | null) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const walletKey = token ? WALLET_KEY(token) : "";
  const txKey = token ? WALLET_TX_KEY(token) : "";

  useSyncExternalStore(
    useCallback(
      (cb) => (walletKey ? subscribeSwr(walletKey, cb) : () => {}),
      [walletKey]
    ),
    () => (walletKey ? readSwr<Wallet>(walletKey) : undefined),
    () => undefined
  );
  useSyncExternalStore(
    useCallback(
      (cb) => (txKey ? subscribeSwr(txKey, cb) : () => {}),
      [txKey]
    ),
    () => (txKey ? readSwr<WalletTransaction[]>(txKey) : undefined),
    () => undefined
  );

  const wallet = walletKey ? readSwr<Wallet>(walletKey) ?? null : null;
  const transactions = txKey ? readSwr<WalletTransaction[]>(txKey) ?? [] : [];

  const reload = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      await Promise.allSettled([
        fetchSwr(
          WALLET_KEY(token),
          async () => {
            return await walletApi.balance(token);
          },
          SwrStaleTime.LIVE
        ),
        fetchSwr(
          WALLET_TX_KEY(token),
          async () => {
            const first = getPageData(await walletApi.transactions(token, { page: 1, limit: 5 }));
            if (first.totalPages <= 1) return first.data;
            const pages = await Promise.all(
              Array.from({ length: Math.min(first.totalPages - 1, 49) }, (_, index) =>
                walletApi.transactions(token, { page: index + 2, limit: 5 })
              )
            );
            return [
              ...first.data,
              ...pages.flatMap((page) => getPageData(page).data),
            ];
          },
          SwrStaleTime.LIVE
        ),
      ]);
      setLoading(false);
    } catch (e) {
      setError(e instanceof ApiClientError ? e.message : "fetch_error");
      setLoading(false);
    }
  }, [token]);

  useEffect(() => {
    if (!token) return;
    if (isStale(WALLET_KEY(token)) || isStale(WALLET_TX_KEY(token))) {
      queueMicrotask(() => { void reload(); });
    }
  }, [token, reload]);

  return {
    wallet,
    transactions,
    loading,
    error,
    reload,
    invalidate: () => {
      if (!token) return;
      invalidateSwr(WALLET_KEY(token));
      invalidateSwr(WALLET_TX_KEY(token));
    },
  };
}

