"use client";

import { useState } from "react";
import { Zap, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { addressLookupApi } from "@/lib/api/services";
import { ApiClientError } from "@/lib/api/client";
import type { Customer } from "@/types/api";
import { cn } from "@/lib/utils";
import { useTranslation } from "@/i18n";

interface QuickCodeLookupProps {
  token: string | null;
  /** Which side this lookup fills — used in success message. */
  target: "sender" | "receiver";
  /** Called when a contact is resolved — caller fills its form fields. */
  onResolved: (contact: Customer, code: string) => void;
  className?: string;
}

/**
 * Inline short-code lookup (SPL like RRMA2929 or customer #MX-1024).
 *
 * Sits at the top of the Sender / Receiver cards in CreateShipmentPage.
 * On success, fires `onResolved` and the parent flashes the fields green
 * (ring-2 ring-emerald-500 transition-all) without leaving the page.
 */
export function QuickCodeLookup({
  token,
  target,
  onResolved,
  className,
}: QuickCodeLookupProps) {
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [flash, setFlash] = useState(false);
  const { t } = useTranslation();

  const handleLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = code.trim().toUpperCase();
    if (!trimmed) {
      toast.error(t("quickLookup.enterCodeError"));
      return;
    }
    if (!token) {
      toast.error(t("common.loginFirst"));
      return;
    }
    setBusy(true);
    try {
      const result = await addressLookupApi.lookup(token, trimmed);
      onResolved(result.contact, result.code);
      setCode("");
      // Trigger green flash effect
      setFlash(true);
      setTimeout(() => setFlash(false), 1500);
      toast.success(
        t("quickLookup.resolvedToast", {
          target: target === "sender" ? t("quickLookup.sender") : t("quickLookup.receiver"),
          source: result.source === "SPL" ? t("quickLookup.nationalAddress") : t("quickLookup.contactRecord"),
        })
      );
    } catch (e) {
      const err = e as ApiClientError;
      toast.error(err.message || t("quickLookup.notFoundError"));
    } finally {
      setBusy(false);
    }
  };

  return (
    <form
      onSubmit={handleLookup}
      className={cn(
        // min-w-0 + overflow-hidden: the form must never push the card wider
        // than the viewport on mobile. The long placeholder inflates the
        // input's intrinsic min-width, so without min-w-0 the flex row refuses
        // to shrink and forces horizontal overflow on narrow phones.
        "min-w-0 w-full overflow-hidden rounded-lg border bg-emerald-50/40 dark:bg-emerald-500/10 p-2.5 transition-all",
        flash ? "border-emerald-500 ring-2 ring-emerald-500/40" : "border-emerald-200 dark:border-emerald-500/30",
        className
      )}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Search className="h-3.5 w-3.5 text-emerald-600 dark:text-emerald-300 shrink-0 ms-1" />
        <input
          type="text"
          value={code}
          onChange={(e) => setCode(e.target.value)}
          placeholder={t("quickLookup.placeholder")}
          // min-w-0 + flex-1: allow the input to shrink below its placeholder's
          // intrinsic width so the row fits any phone width. Placeholder text
          // is preserved (not shortened) — it simply clips when space is tight.
          className="flex-1 min-w-0 w-full bg-transparent text-xs text-foreground outline-none placeholder:text-muted-foreground/70"
          dir="ltr"
        />
        <button
          type="submit"
          disabled={busy || !code.trim()}
          // shrink-0: keep the button at its natural width; the input absorbs
          // the available space instead of the button pushing the row wider.
          className="shrink-0 inline-flex items-center gap-1 rounded-md bg-emerald-600 px-2.5 py-1 text-[11px] font-semibold text-white hover:bg-emerald-700 disabled:opacity-50 transition-colors whitespace-nowrap"
        >
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin" />
          ) : (
            <Zap className="h-3 w-3" />
          )}
          {t("quickLookup.fetchByCode")}
        </button>
      </div>
    </form>
  );
}
