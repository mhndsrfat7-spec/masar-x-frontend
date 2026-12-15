"use client";

import { useMemo, useState, useEffect, useRef, useCallback } from "react";
import {
  ArrowDownLeft,
  ArrowUpRight,
  ChevronLeft,
  ChevronRight,
  Plus,
  Banknote,
  Loader2,
  CreditCard,
  Info,
  Wallet as WalletIcon,
  TrendingUp,
  Clock,
  Download,
  Apple,
  Copy,
  Check,
  ShieldCheck,
  ArrowDownToLine,
  Receipt,
  AlertCircle,
  CircleCheck,
  RotateCcw,
  Lock,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useWallet } from "@/hooks/useWallet";
import { usePagination } from "@/hooks/useDebounce";
import { walletApi, bankAccountsApi, isDemoMode, type SavedBankAccount } from "@/lib/api/services";
import { useRouterStore } from "@/store/routerStore";
import { ApiClientError } from "@/lib/api/client";
import { PageHeader } from "@/components/common/PageHeader";
import { SavedBankAccounts } from "@/components/common/SavedBankAccounts";
import { PasswordConfirmModal } from "@/components/common/PasswordConfirmModal";
import {
  ProfileRestrictionAlert,
  useIsProfileRestricted,
} from "@/components/common/ProfileRestrictionAlert";
import {
  LoadingState,
  ErrorState,
  EmptyState,
} from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
  DialogFooter,
} from "@/components/ui/dialog";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  formatSAR,
  formatDateTime,
  halToSar,
} from "@/lib/format";
import { cn } from "@/lib/utils";
import { useTranslation, tStatic } from "@/i18n";
import type {
  WalletTransaction,
  TopupIntentRequest,
  TopupIntentResult,
} from "@/types/api";

/* ============================================================================
 * Inline Moyasar payment (Payment Intent V3)
 * --------------------------------------------------------------------------
 * The self-hosted SDK (public/moyasar.min.js — no external CDN) is injected
 * once per page session. The SDK renders card fields inside its own iframes,
 * so no card data / CVC ever touches React state or our logs.
 * ==========================================================================*/

/** Minimal typing for the self-hosted Moyasar.js SDK (payment-intent mode). */
interface MoyasarInlineConfig {
  element: HTMLElement;
  amount: number;
  currency: string;
  description: string;
  use_payment_intent: boolean;
  payment_intent: { id: string; client_secret: string };
  publishable_api_key: string;
  callback_url: string;
  methods: string[];
  apple_pay?: { country: string; label: string };
  language: string;
  country: string;
  save_card: boolean;
  on_completed?: (payment: { status?: string; [k: string]: unknown }) => void | Promise<void>;
  on_failure?: (payment?: { status?: string; [k: string]: unknown }) => void | Promise<void>;
}

interface MoyasarSdk {
  init: (config: MoyasarInlineConfig) => void;
}

declare global {
  interface Window {
    moyasar?: MoyasarSdk;
    Moyasar?: MoyasarSdk;
  }
}

const MOYASAR_PUBLISHABLE_KEY = process.env.NEXT_PUBLIC_MOYASAR_PUBLISHABLE_KEY ?? "";

/** Resolves once /moyasar.min.js has been appended and executed (single load). */
let moyasarSdkPromise: Promise<MoyasarSdk> | null = null;

function loadMoyasarSdk(): Promise<MoyasarSdk> {
  if (typeof window === "undefined") {
    return Promise.reject(new Error("moyasar_sdk_ssr"));
  }
  const existing = window.moyasar ?? window.Moyasar;
  if (existing) return Promise.resolve(existing);
  if (moyasarSdkPromise) return moyasarSdkPromise;

  moyasarSdkPromise = new Promise<MoyasarSdk>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "/moyasar.min.js"; // self-hosted — no external CDN
    script.async = true;
    script.onload = () => {
      const sdk = window.moyasar ?? window.Moyasar;
      if (sdk) resolve(sdk);
      else {
        moyasarSdkPromise = null;
        reject(new Error("moyasar_sdk_missing"));
      }
    };
    script.onerror = () => {
      moyasarSdkPromise = null;
      reject(new Error("moyasar_sdk_load_failed"));
    };
    document.head.appendChild(script);
  });
  return moyasarSdkPromise;
}

/** Active inline payment intent + a mount counter (forces a fresh SDK mount on retry). */
type InlineIntent = TopupIntentResult & { attempt: number };

/** Backend topup status buckets (webhook-driven). */
const TOPUP_PAID_STATUSES = ["PAID", "COMPLETED", "APPROVED", "SUCCESS"];
const TOPUP_FAILED_STATUSES = ["FAILED", "REJECTED", "CANCELLED", "CANCELED", "EXPIRED"];

export function WalletPage() {
  const { token } = useAuth();
  const { wallet, transactions, loading, error, reload } = useWallet(token);
  const routeParams = useRouterStore((s) => s.params);
  const navigate = useRouterStore((s) => s.navigate);
  const isProfileRestricted = useIsProfileRestricted();
  const { t } = useTranslation();
  const demoMode = isDemoMode();

  const [open, setOpen] = useState(false);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState<"card" | "bank_transfer">("card");
  const [busy, setBusy] = useState(false);
  // Inline card-payment state machine:
  //   amount     → choose amount + method
  //   creating   → POST /wallet/topup/intent in flight
  //   form       → Moyasar inline form mounted (SDK owns the card fields)
  //   processing → on_completed fired → backend verify + webhook polling
  //   done / pending / failed → terminal panels
  const [paymentStep, setPaymentStep] = useState<
    "amount" | "creating" | "form" | "processing" | "done" | "pending" | "failed"
  >("amount");
  const [paymentNotice, setPaymentNotice] = useState<string | null>(null);
  const { locale } = useTranslation();
  const [period, setPeriod] = useState("all");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");

  // Inline card sub-method — only real Moyasar methods (creditcard / applepay).
  const [cardMethod, setCardMethod] = useState<"card" | "apple_pay">("card");
  // Active inline payment intent (single-use client_secret from the backend).
  const [intent, setIntent] = useState<InlineIntent | null>(null);
  // True while the self-hosted Moyasar SDK is loading/mounting its form.
  const [sdkLoading, setSdkLoading] = useState(false);
  // DOM container the Moyasar SDK mounts its PCI-compliant form into.
  const moyasarFormRef = useRef<HTMLDivElement | null>(null);
  // Controller of the running verify/poll reconciliation loop.
  const finalizeCtrlRef = useRef<{ cancelled: boolean; timer?: ReturnType<typeof setTimeout> } | null>(null);
  // Latest-ref so the SDK callbacks always invoke the current implementation
  // without the form effect depending on it (no re-mounts mid-payment).
  const finalizeTopupRef = useRef<(topupId: string) => void>(() => {});
  // NEW: bank transfer — selected saved account + reference + receipt
  const [selectedBankAccountId, setSelectedBankAccountId] = useState<string>("");
  const [bankAccounts, setBankAccounts] = useState<SavedBankAccount[]>([]);
  const [referenceNumber, setReferenceNumber] = useState("");
  const [copiedIban, setCopiedIban] = useState(false);
  const [companyBankInfo, setCompanyBankInfo] = useState<{
    bankName: string;
    accountName: string;
    iban: string;
    swiftCode: string;
  } | null>(null);
  const [bankInfoLoading, setBankInfoLoading] = useState(false);
  const [bankInfoError, setBankInfoError] = useState(false);
  // True when loading the saved bank accounts failed (distinct from "empty").
  const [bankAccountsError, setBankAccountsError] = useState(false);

  // NEW: withdraw modal state
  const [withdrawOpen, setWithdrawOpen] = useState(false);
  const [withdrawAmount, setWithdrawAmount] = useState("");
  const [withdrawBankAccountId, setWithdrawBankAccountId] = useState("");
  const [withdrawBusy, setWithdrawBusy] = useState(false);
  const [passwordModalOpen, setPasswordModalOpen] = useState(false);
  const [passwordAction, setPasswordAction] = useState<"withdraw" | "topup-bank" | null>(null);

  // Load saved bank accounts for the topup/withdraw dropdowns (retryable —
  // a failure surfaces an inline error row instead of failing silently).
  const loadBankAccounts = useCallback(() => {
    if (!token) return;
    setBankAccountsError(false);
    bankAccountsApi
      .list(token)
      .then(setBankAccounts)
      .catch(() => {
        setBankAccounts([]);
        setBankAccountsError(true);
      });
  }, [token]);

  useEffect(() => {
    if (!token) return;
    // Fetch inline (promise callbacks are async → no synchronous setState in
    // the effect body). The retry button uses loadBankAccounts directly.
    bankAccountsApi
      .list(token)
      .then((list) => {
        setBankAccounts(list);
        setBankAccountsError(false);
      })
      .catch(() => {
        setBankAccounts([]);
        setBankAccountsError(true);
      });
  }, [token]);

  // Deep-link support: HeroBanner "شحن المحفظة" navigates here with
  // { topup: "1" } to open the topup dialog directly. The param is cleared
  // right away so a refresh (or the browser Back button) doesn't reopen it.
  useEffect(() => {
    if (String(routeParams.topup) !== "1") return;
    // queueMicrotask: same pattern as the router prefill — keeps the state
    // update out of the synchronous effect body.
    queueMicrotask(() => {
      setOpen(true);
      navigate("wallet");
    });
  }, [routeParams.topup, navigate]);

  // Cancel any in-flight payment reconciliation when the page unmounts.
  useEffect(() => {
    return () => {
      const ctrl = finalizeCtrlRef.current;
      if (ctrl) {
        ctrl.cancelled = true;
        if (ctrl.timer) clearTimeout(ctrl.timer);
      }
    };
  }, []);

  // Never trust the provider's query-string status. After Moyasar returns, poll
  // the backend-owned topup id saved before redirecting and wait for webhook credit.
  useEffect(() => {
    if (!token || typeof window === "undefined") return;
    const topupId = window.sessionStorage.getItem("masarx:pending-wallet-topup");
    if (!topupId) return;

    let active = true;
    let attempts = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const checkStatus = async () => {
      try {
        const result = await walletApi.topupStatus(token, topupId);
        if (!active) return;
        const status = String(result.status ?? "").toUpperCase();
        if (["PAID", "COMPLETED", "APPROVED", "SUCCESS"].includes(status)) {
          window.sessionStorage.removeItem("masarx:pending-wallet-topup");
          await reload();
          if (active) toast.success(locale === "ar" ? "تم تأكيد شحن المحفظة من الخادم." : "The backend confirmed your wallet topup.");
          return;
        }
        if (["FAILED", "REJECTED", "CANCELLED", "CANCELED", "EXPIRED"].includes(status)) {
          window.sessionStorage.removeItem("masarx:pending-wallet-topup");
          toast.error(locale === "ar" ? "لم يكتمل شحن المحفظة." : "The wallet topup did not complete.");
          return;
        }
      } catch {
        // Keep polling briefly; the provider redirect can race the backend webhook.
      }

      attempts += 1;
      if (active && attempts < 20) timer = setTimeout(checkStatus, 3000);
      else if (active) toast.info(locale === "ar" ? "ما زال الشحن قيد التحقق. حدّث المحفظة لاحقًا." : "The topup is still processing. Refresh the wallet later.");
    };

    void checkStatus();
    return () => {
      active = false;
      if (timer) clearTimeout(timer);
    };
  }, [token, reload, routeParams.id, locale]);

  const loadCompanyBankInfo = async () => {
    if (demoMode || !token || bankInfoLoading || companyBankInfo) return;
    setBankInfoLoading(true);
    setBankInfoError(false);
    try {
      const response = await walletApi.bankTransferInstructions(token);
      const data = (response as { data?: Record<string, unknown> }).data ?? response;
      const iban = typeof data.iban === "string" ? data.iban.trim() : "";
      if (!iban) throw new Error("bank_transfer_details_missing");
      setCompanyBankInfo({
        bankName: typeof data.bankName === "string" ? data.bankName : "",
        accountName: typeof data.accountName === "string" ? data.accountName : "",
        iban,
        swiftCode: typeof data.swiftCode === "string" ? data.swiftCode : "",
      });
    } catch {
      setBankInfoError(true);
    } finally {
      setBankInfoLoading(false);
    }
  };

  const handleCopyIban = async () => {
    if (!companyBankInfo?.iban) return;
    try {
      await navigator.clipboard.writeText(companyBankInfo.iban);
      setCopiedIban(true);
      toast.success(t("bankAccounts.ibanCopiedToast"));
      setTimeout(() => setCopiedIban(false), 2000);
    } catch {
      toast.error(t("common.copyFailed"));
    }
  };

  const balance = wallet?.balanceHal
    ? halToSar(wallet.balanceHal)
    : (wallet?.balance ?? 0);
  const pending = wallet?.pendingHal
    ? halToSar(wallet.pendingHal)
    : (wallet?.pending ?? 0);
  const codPending = wallet?.codPendingHal
    ? halToSar(wallet.codPendingHal)
    : (wallet?.codPending ?? 0);
  const codCollected = wallet?.codCollectedHal
    ? halToSar(wallet.codCollectedHal)
    : (wallet?.codCollected ?? 0);

  // Amount (SAR) displayed on the inline payment panels.
  const payAmountSar = intent ? halToSar(intent.amountHal) : Number(amount) || 0;

  const filteredTransactions = useMemo(() => {
    const now = new Date();
    const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
    const month = today.slice(0, 7);

    return transactions.filter((transaction) => {
      const createdAt = transaction.createdAt ? new Date(transaction.createdAt) : null;
      const validDate = createdAt && !Number.isNaN(createdAt.getTime());
      const transactionDate = validDate
        ? `${createdAt.getFullYear()}-${String(createdAt.getMonth() + 1).padStart(2, "0")}-${String(createdAt.getDate()).padStart(2, "0")}`
        : "";
      const typeText = `${transaction.type ?? ""} ${transaction.description ?? ""} ${transaction.descriptionAr ?? ""}`.toLowerCase();

      if (period === "today" && transactionDate !== today) return false;
      if (period === "month" && !transactionDate.startsWith(month)) return false;
      if (period === "cod" && !/(cod|الدفع عند الاستلام|تحصيل عند الاستلام)/i.test(typeText)) return false;
      if (period === "custom") {
        if (!validDate) return false;
        if (dateFrom && transactionDate < dateFrom) return false;
        if (dateTo && transactionDate > dateTo) return false;
      }
      return true;
    });
  }, [transactions, period, dateFrom, dateTo]);

  // NEW: paginate the filtered transactions list (20 per page) like ShipmentsPage.
  const {
    paginated: paginatedTransactions,
    page: txPage,
    totalPages: txTotalPages,
    hasNext: txHasNext,
    hasPrev: txHasPrev,
    nextPage: txNextPage,
    prevPage: txPrevPage,
  } = usePagination(filteredTransactions, 20);

  /** Creates a fresh Moyasar Payment Intent (POST /wallet/topup/intent) and
   *  mounts the inline SDK form. Every call builds a NEW request object, so
   *  the apiClient attaches a NEW Idempotency-Key — a retry after failure can
   *  never resurrect the previous, expired intent. */
  const startInlinePayment = async () => {
    if (!token) return;
    const value = Number(amount);
    if (!value || value < 10) {
      toast.error(t("walletPage.errors.enterValidAmount"));
      return;
    }
    setBusy(true);
    setPaymentNotice(null);
    setPaymentStep("creating");
    try {
      const request: TopupIntentRequest = {
        amountHal: Math.round(value * 100),
        method: cardMethod === "apple_pay" ? "MOYASAR_APPLE_PAY" : "MOYASAR_CARD",
        saveCard: false,
      };
      const result = await walletApi.topupIntent(token, request);
      // Normalize defensively (the demo-mode mock branch returns looser types).
      const topupId = typeof result.topupId === "string" ? result.topupId : "";
      const paymentIntentId = typeof result.paymentIntentId === "string" ? result.paymentIntentId : "";
      const clientSecret = typeof result.clientSecret === "string" ? result.clientSecret : "";
      const amountHal = typeof result.amountHal === "number" ? result.amountHal : Math.round(value * 100);
      const currency = typeof result.currency === "string" ? result.currency : "SAR";
      const expiresAt = typeof result.expiresAt === "string" ? result.expiresAt : "";
      if (!topupId || !paymentIntentId || !clientSecret) {
        throw new Error("moyasar_intent_incomplete");
      }
      // Remember the backend-owned topup id so the 3DS-return poller that
      // runs on page load can reconcile if the bank redirects the full page.
      window.sessionStorage.setItem("masarx:pending-wallet-topup", topupId);
      setIntent((prev) => ({
        topupId,
        paymentIntentId,
        clientSecret, // single-use secret — never logged
        amountHal,
        currency,
        expiresAt,
        attempt: (prev?.attempt ?? 0) + 1,
      }));
      setPaymentStep("form");
    } catch (error) {
      const message = error instanceof ApiClientError
        ? error.message
        : locale === "ar"
          ? "تعذر بدء عملية الدفع الآمنة. لم يتم اعتماد أي مبلغ."
          : "Could not start the secure payment. No wallet credit was recorded.";
      setPaymentNotice(message);
      setPaymentStep("failed");
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  /** Retry after a failed payment — starts a brand-new intent. */
  const retryPayment = () => {
    setPaymentNotice(null);
    void startInlinePayment();
  };

  const handleTopup = async () => {
    if (!token) return;
    if (isProfileRestricted) {
      toast.warning(t("walletPage.errors.restrictedTopupWarning"));
      return;
    }
    const value = Number(amount);
    if (!value || value < 10) {
      toast.error(t("walletPage.errors.enterValidAmount"));
      return;
    }
    if (method === "bank_transfer") {
      if (bankAccounts.length === 0) {
        toast.error(t("walletPage.errors.addSavedBankAccountFirst"));
        return;
      }
      if (!selectedBankAccountId) {
        toast.error(t("walletPage.errors.selectSourceBankAccountError"));
        return;
      }
      if (!referenceNumber.trim()) {
        toast.error(t("walletPage.errors.enterTransferRefError"));
        return;
      }
      setPasswordAction("topup-bank");
      setPasswordModalOpen(true);
      return;
    }

    // Demo mode is explicitly synthetic — simulate the credit directly.
    if (demoMode) {
      setBusy(true);
      try {
        await walletApi.topup(token, {
          amountHal: Math.round(value * 100),
          method: cardMethod === "apple_pay" ? "MOYASAR_APPLE_PAY" : "MOYASAR_CARD",
          saveCard: false,
        });
        await reload();
        toast.success(locale === "ar" ? "تمت محاكاة الشحن في الوضع التجريبي." : "Topup simulated in demo mode.");
        setOpen(false);
        setAmount("");
        setPaymentStep("amount");
      } catch (error) {
        toast.error(
          error instanceof ApiClientError
            ? error.message
            : locale === "ar"
              ? "تعذر إتمام الشحن التجريبي."
              : "Could not complete the demo topup."
        );
      } finally {
        setBusy(false);
      }
      return;
    }

    // Real backend → inline Moyasar Payment Intent flow.
    await startInlinePayment();
  };

  /** Reconciles a completed SDK payment with the backend:
   *  1) POST /wallet/topup/{id}/verify — the server asks Moyasar (secret key)
   *     whether the intent was paid and credits the wallet idempotently.
   *  2) If verify is not deployed yet (404) or the network blips, poll
   *     GET /wallet/topup/{id} every 3s (max 30 attempts) — the Moyasar
   *     webhook remains the source of truth and flips the status to PAID.
   *  Terminal outcomes: done / failed / pending (timeout while PENDING —
   *  the wallet balance is refreshed anyway). */
  const finalizeTopup = (topupId: string) => {
    if (!token) return;
    // Cancel any previous reconciliation loop before starting a new one.
    const previous = finalizeCtrlRef.current;
    if (previous) {
      previous.cancelled = true;
      if (previous.timer) clearTimeout(previous.timer);
    }
    const ctrl = { cancelled: false, timer: undefined as ReturnType<typeof setTimeout> | undefined };
    finalizeCtrlRef.current = ctrl;

    setPaymentNotice(null);
    setPaymentStep("processing");

    const finishDone = async () => {
      if (ctrl.cancelled) return;
      window.sessionStorage.removeItem("masarx:pending-wallet-topup");
      setPaymentStep("done");
      toast.success(t("walletPage.paymentSuccessTitle"));
      await reload(); // refresh balance + transactions
    };
    const finishFailed = () => {
      if (ctrl.cancelled) return;
      window.sessionStorage.removeItem("masarx:pending-wallet-topup");
      setPaymentStep("failed");
    };
    const finishPending = async () => {
      if (ctrl.cancelled) return;
      // The webhook is late — the money left the card; refresh the balance
      // anyway and keep the session key so a later remount re-checks it.
      setPaymentStep("pending");
      toast.info(t("walletPage.paymentPendingTitle"));
      await reload();
    };

    const pollStatus = async (attempt: number) => {
      if (ctrl.cancelled) return;
      try {
        const res = await walletApi.topupStatus(token, topupId);
        const s = String(res.status ?? "").toUpperCase();
        if (TOPUP_PAID_STATUSES.includes(s)) {
          await finishDone();
          return;
        }
        if (TOPUP_FAILED_STATUSES.includes(s)) {
          finishFailed();
          return;
        }
      } catch {
        // Transient error — keep polling while attempts remain.
      }
      if (ctrl.cancelled) return;
      if (attempt + 1 >= 30) {
        await finishPending();
        return;
      }
      ctrl.timer = setTimeout(() => void pollStatus(attempt + 1), 3000);
    };

    void (async () => {
      try {
        const res = await walletApi.topupVerify(token, topupId);
        const s = String(res.status ?? "").toUpperCase();
        if (TOPUP_PAID_STATUSES.includes(s)) {
          await finishDone();
          return;
        }
        if (TOPUP_FAILED_STATUSES.includes(s)) {
          finishFailed();
          return;
        }
        // PENDING / unknown → fall through to webhook-driven polling.
      } catch {
        // Verify endpoint not deployed (404) or a network error → poll status.
      }
      if (ctrl.cancelled) return;
      void pollStatus(0);
    })();
  };

  // Keep the SDK callbacks pointing at the latest finalize implementation
  // without making the form effect depend on it (no re-mounts mid-payment).
  useEffect(() => {
    finalizeTopupRef.current = finalizeTopup;
  });

  // Mount the self-hosted Moyasar form (payment-intent mode) whenever the
  // "form" step becomes active with a live intent. Card fields are rendered
  // by the SDK inside its own iframes — no card data touches React state.
  useEffect(() => {
    if (paymentStep !== "form" || !intent) return;
    const wrapper = moyasarFormRef.current;
    if (!wrapper) return;

    let cancelled = false;
    setSdkLoading(true);

    const mount = async () => {
      let sdk: MoyasarSdk;
      try {
        sdk = await loadMoyasarSdk();
      } catch {
        if (!cancelled) {
          setSdkLoading(false);
          setPaymentNotice(
            locale === "ar"
              ? "تعذر تحميل وحدة الدفع الآمنة. تحقق من اتصالك وأعد المحاولة."
              : "Could not load the secure payment module. Check your connection and retry."
          );
          setPaymentStep("failed");
        }
        return;
      }
      if (cancelled) return;
      if (!MOYASAR_PUBLISHABLE_KEY) {
        setSdkLoading(false);
        setPaymentNotice(
          locale === "ar"
            ? "مفتاح الدفع غير مُهيّأ. تواصل مع الدعم."
            : "The payment key is not configured. Contact support."
        );
        setPaymentStep("failed");
        return;
      }

      // Fresh container per intent/retry — the SDK binds to a real DOM node.
      wrapper.innerHTML = "";
      const formDiv = document.createElement("div");
      wrapper.appendChild(formDiv);

      // Mount after paint so the SDK measures a laid-out container.
      requestAnimationFrame(() => {
        if (cancelled) return;
        try {
          sdk.init({
            element: formDiv,
            amount: intent.amountHal, // halalas
            currency: "SAR",
            description: `شحن محفظة مسار إكس #${intent.topupId.slice(-8)}`,
            use_payment_intent: true,
            payment_intent: {
              id: intent.paymentIntentId,
              client_secret: intent.clientSecret,
            },
            publishable_api_key: MOYASAR_PUBLISHABLE_KEY,
            callback_url: window.location.origin,
            methods: ["creditcard", "applepay"],
            apple_pay: { country: "SA", label: "Masar X Wallet Topup" },
            language: "ar",
            country: "SA",
            save_card: false,
            on_completed: async () => {
              // "paid" or the 3DS path — reconcile against the backend.
              // MUST be a promise-based callback (Moyasar SDK requirement —
              // a sync callback aborts form rendering with
              // "On completed must be a promise based callback").
              await finalizeTopupRef.current(intent.topupId);
            },
            on_failure: async (payment) => {
              if (cancelled) return;
              setSdkLoading(false);
              // Surface the gateway's decline reason (never card data).
              const src = payment?.source as { message?: string } | undefined;
              if (src?.message) setPaymentNotice(src.message);
              setPaymentStep("failed");
            },
          });
          if (!cancelled) setSdkLoading(false);
        } catch {
          if (!cancelled) {
            setSdkLoading(false);
            setPaymentNotice(
              locale === "ar"
                ? "تعذر تهيئة نموذج الدفع. أعد المحاولة."
                : "Could not initialize the payment form. Please retry."
            );
            setPaymentStep("failed");
          }
        }
      });
    };

    void mount();
    return () => {
      cancelled = true;
      wrapper.innerHTML = ""; // unmount the SDK form
    };
  }, [paymentStep, intent]);

  /** Runs after the password modal confirms a bank-transfer topup. */
  const confirmTopupBank = async () => {
    if (!token) return;
    if (demoMode) {
      toast.error(
        locale === "ar"
          ? "التحويل البنكي معطل في الوضع التجريبي."
          : "Bank transfers are disabled in demo mode."
      );
      return;
    }
    if (!companyBankInfo?.iban) {
      toast.error(
        locale === "ar"
          ? "تعذر تحميل بيانات التحويل البنكي الرسمية. لم يتم إرسال الطلب."
          : "Official bank transfer details are unavailable. No request was submitted."
      );
      return;
    }
    const value = Number(amount);
    if (!value || value < 10) return;
    setBusy(true);
    try {
      // Match the v2.7.6 backend contract: amountHal, senderName, reference,
      // and bankName. Avoid sending the older transferRef/paymentMethod aliases.
      const selectedBank = bankAccounts.find((a) => a.id === selectedBankAccountId);
      await walletApi.topupBankTransfer(token, {
        amountHal: Math.round(value * 100),
        reference: referenceNumber.trim(),
        bankName: selectedBank?.bankName ?? "",
        senderName: selectedBank?.accountHolderName ?? "",
      });
      toast.success(t("walletPage.errors.bankTransferSubmittedToast"));
      toast.info(t("walletPage.errors.bankTransferWhatsappHint"));
      setOpen(false);
      setAmount("");
      setReferenceNumber("");
      setSelectedBankAccountId("");
      setPasswordAction(null);
      reload();
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : t("walletPage.errors.bankTransferSubmitFailed")
      );
    } finally {
      setBusy(false);
    }
  };

  /** Open the withdraw dialog (button is always visible on the balance card). */
  const openWithdraw = () => {
    if (isProfileRestricted) {
      toast.warning(t("walletPage.errors.restrictedWithdrawWarning"));
      return;
    }
    if (balance <= 0) {
      toast.error(t("walletPage.errors.noBalanceToWithdraw"));
      return;
    }
    setWithdrawAmount("");
    setWithdrawBankAccountId(bankAccounts.find((a) => a.isDefault)?.id ?? "");
    setWithdrawOpen(true);
  };

  /** Runs after the password modal confirms a withdrawal. */
  const confirmWithdraw = async () => {
    if (!token) return;
    const value = Number(withdrawAmount);
    if (!value || value < 1) {
      toast.error(t("walletPage.errors.enterValidWithdrawAmount"));
      return;
    }
    if (value > balance) {
      toast.error(t("walletPage.errors.amountExceedsBalance"));
      return;
    }
    if (!withdrawBankAccountId) {
      toast.error(t("walletPage.errors.selectReceivingBankAccount"));
      return;
    }
    setWithdrawBusy(true);
    try {
      await walletApi.withdraw(token, {
        amount: value,
        amountHal: Math.round(value * 100),
        bankAccountId: withdrawBankAccountId,
      });
      toast.success(t("walletPage.errors.withdrawSuccessToast"));
      setWithdrawOpen(false);
      setWithdrawAmount("");
      setPasswordAction(null);
      reload();
    } catch (e) {
      toast.error(
        e instanceof ApiClientError ? e.message : t("walletPage.errors.withdrawFailed")
      );
    } finally {
      setWithdrawBusy(false);
    }
  };

  /** Dispatch the confirmed action based on which flow triggered the password modal. */
  const handlePasswordConfirmed = async () => {
    if (passwordAction === "withdraw") {
      await confirmWithdraw();
    } else if (passwordAction === "topup-bank") {
      await confirmTopupBank();
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("walletPage.title")}
        description={t("walletPage.description")}
      />

      {/* Restricted-browsing guidance card */}
      <ProfileRestrictionAlert />

      {/* Premium wallet balance card */}
      <div className="w-full">
        <Card className="relative isolate overflow-hidden rounded-3xl border-0 bg-[linear-gradient(125deg,#181210_0%,#241611_52%,#B94A20_100%)] text-white shadow-[0_18px_48px_-18px_rgba(37,21,14,0.55)]">
          <div aria-hidden="true" className="pointer-events-none absolute -end-16 -top-24 h-64 w-64 rounded-full bg-orange-300/15 blur-3xl" />
          <div aria-hidden="true" className="pointer-events-none absolute -bottom-28 -start-16 h-64 w-64 rounded-full bg-amber-200/10 blur-3xl" />
          <CardContent className="relative z-10 p-4 sm:p-6">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="mb-2 flex items-center gap-2">
                  <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 shadow-inner">
                    <WalletIcon className="h-[18px] w-[18px] text-orange-100" />
                  </span>
                  <p className="text-sm font-semibold tracking-wide text-white/80">{t("walletPage.availableBalance")}</p>
                </div>
                <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1" dir="ltr">
                  <span className="text-3xl font-extrabold tracking-tight tabular-nums sm:text-4xl">{formatSAR(balance, { withSymbol: false })}</span>
                  <span className="text-sm font-semibold text-orange-100/75">{t("common.sar")}</span>
                </div>
                <p className="mt-1 text-[10px] font-medium text-white/55">
                  {t("walletPage.accountStatusLine", { status: wallet?.negativeBalance ? t("walletPage.statusDebit") : t("walletPage.statusActive") })}
                </p>
              </div>
              <Badge className="shrink-0 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-[10px] font-semibold text-white shadow-none hover:bg-white/10">{t("common.sarCode")}</Badge>
            </div>

            <div className="my-3 h-px bg-gradient-to-r from-white/25 via-white/10 to-transparent" />

            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="grid flex-1 grid-cols-2 gap-2 sm:max-w-[430px] sm:gap-4">
                <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2">
                  <div className="mb-1 flex items-center gap-1.5 text-white/65">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-amber-300/15 text-amber-200"><Clock className="h-3 w-3" /></span>
                    <span className="truncate text-[10px] font-medium">{t("walletPage.pendingStat")}</span>
                  </div>
                  <p className="truncate text-sm font-bold tabular-nums text-white sm:text-base" dir="ltr">
                    {formatSAR(pending, { withSymbol: false })}<span className="ms-1 text-[9px] font-medium text-white/55">{t("common.sar")}</span>
                  </p>
                </div>
                <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.06] px-2.5 py-2">
                  <div className="mb-1 flex items-center gap-1.5 text-white/65">
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-md bg-orange-300/15 text-orange-200"><TrendingUp className="h-3 w-3" /></span>
                    <span className="truncate text-[10px] font-medium">{t("walletPage.codCollectedStat")}</span>
                  </div>
                  <p className="truncate text-sm font-bold tabular-nums text-white sm:text-base" dir="ltr">
                    {formatSAR(codCollected, { withSymbol: false })}<span className="ms-1 text-[9px] font-medium text-white/55">{t("common.sar")}</span>
                  </p>
                </div>
              </div>
              <div className="flex w-full shrink-0 items-center gap-2 sm:w-auto sm:min-w-[260px]">
                <Dialog
                  open={open}
                  onOpenChange={(o) => {
                    setOpen(o);
                    if (!o && paymentStep !== "processing") {
                      // Reset the entry form. Closing while "processing" keeps
                      // the state so the background verify/poll loop can still
                      // finish, toast the result, and refresh the balance.
                      setPaymentStep("amount");
                      setPaymentNotice(null);
                      setIntent(null);
                      setSdkLoading(false);
                    }
                  }}
                >
            <DialogTrigger asChild>
              <Button className="h-9 min-w-0 flex-1 gap-1.5 rounded-xl border border-white/15 bg-white px-2 text-xs font-semibold text-[#25150E] shadow-sm hover:bg-orange-50 sm:h-10 sm:px-4 sm:text-sm">
                <Plus className="h-4 w-4" />
                {t("walletPage.topupWalletBtn")}
              </Button>
            </DialogTrigger>
            <DialogContent aria-describedby={undefined} className="flex max-h-[88dvh] flex-col gap-4 overflow-hidden rounded-xl p-4 pb-[max(1rem,env(safe-area-inset-bottom))] sm:h-auto sm:max-h-[90dvh] sm:max-w-lg sm:p-6">
              <DialogHeader>
                <DialogTitle>{t("walletPage.topupDialogTitle")}</DialogTitle>
              </DialogHeader>
              <div className="min-h-0 flex-1 space-y-4 overflow-y-auto py-1">
                {method === "card" && paymentStep !== "amount" ? (
                  paymentStep === "creating" ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between rounded-xl border border-border bg-muted/40 px-3 py-2.5 text-sm">
                        <span className="text-muted-foreground">{t("walletPage.amountSummaryLabel")}</span>
                        <span className="font-bold tabular-nums" dir="ltr">
                          {formatSAR(payAmountSar, { withSymbol: false })} {t("common.sar")}
                        </span>
                      </div>
                      <div role="status" className="flex items-center gap-2 rounded-xl border border-primary/20 bg-primary/5 p-3 text-sm leading-relaxed text-foreground">
                        <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                        {t("walletPage.payingBtn")}
                      </div>
                      {paymentNotice && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-200">
                          {paymentNotice}
                        </div>
                      )}
                    </div>
                  ) : paymentStep === "form" ? (
                    <div className="space-y-3">
                      <div className="flex items-center justify-between gap-3 rounded-xl border border-border bg-muted/40 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-foreground">{t("walletPage.inlinePayTitle")}</p>
                          <p className="mt-0.5 text-[10px] leading-relaxed text-muted-foreground">
                            {t("walletPage.inlinePayDesc")}
                          </p>
                        </div>
                        <div className="shrink-0 text-end">
                          <p className="text-[10px] text-muted-foreground">{t("walletPage.amountSummaryLabel")}</p>
                          <p className="text-base font-extrabold tabular-nums text-foreground" dir="ltr">
                            {formatSAR(payAmountSar, { withSymbol: false })} {t("common.sar")}
                          </p>
                        </div>
                      </div>
                      <p className="flex items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 py-1.5 text-[11px] font-medium text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-500/10 dark:text-emerald-300">
                        <Lock className="h-3.5 w-3.5 shrink-0" />
                        {t("walletPage.secureNote")}
                      </p>
                      {sdkLoading && (
                        <div role="status" className="flex items-center justify-center gap-2 rounded-xl border border-dashed border-border p-8 text-sm text-muted-foreground">
                          <Loader2 className="h-4 w-4 animate-spin" />
                          {t("walletPage.payingBtn")}
                        </div>
                      )}
                      {/* The self-hosted Moyasar SDK mounts its PCI-compliant
                          card iframes inside this container (RTL, Arabic). */}
                      <div ref={moyasarFormRef} dir="rtl" className="min-h-8" aria-busy={sdkLoading} />
                      {paymentNotice && (
                        <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-[11px] leading-relaxed text-amber-800 dark:border-amber-400/40 dark:bg-amber-500/10 dark:text-amber-200">
                          {paymentNotice}
                        </div>
                      )}
                    </div>
                  ) : paymentStep === "processing" ? (
                    <div className="flex flex-col items-center justify-center gap-4 py-10 text-center">
                      <Loader2 className="h-12 w-12 animate-spin text-primary" aria-hidden="true" />
                      <div className="space-y-1">
                        <p className="text-base font-bold text-foreground">{t("walletPage.processingPayment")}</p>
                        <p className="text-xs leading-relaxed text-muted-foreground">
                          {locale === "ar"
                            ? "جارٍ التحقق من الدفع لدى الخادم — لا تغلق النافذة حتى انتهاء التأكيد."
                            : "Verifying the payment with the server — keep this window open until confirmed."}
                        </p>
                      </div>
                      <p className="rounded-lg bg-muted/50 px-4 py-2 text-sm font-bold tabular-nums text-foreground" dir="ltr">
                        {formatSAR(payAmountSar, { withSymbol: false })} {t("common.sar")}
                      </p>
                    </div>
                  ) : paymentStep === "done" ? (
                    <div className="flex flex-col items-center justify-center gap-4 py-8 text-center">
                      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-emerald-100 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-400">
                        <CircleCheck className="h-10 w-10" aria-hidden="true" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-lg font-extrabold text-foreground">{t("walletPage.paymentSuccessTitle")}</p>
                        <p className="text-sm leading-relaxed text-muted-foreground">
                          {t("walletPage.paymentSuccessBody", { amount: formatSAR(payAmountSar, { withSymbol: false }) })}
                        </p>
                      </div>
                      <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Lock className="h-3.5 w-3.5" />
                        {t("walletPage.secureNote")}
                      </p>
                    </div>
                  ) : paymentStep === "pending" ? (
                    <div className="flex flex-col items-center justify-center gap-4 py-8 text-center">
                      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-amber-100 text-amber-600 dark:bg-amber-500/15 dark:text-amber-400">
                        <Clock className="h-10 w-10" aria-hidden="true" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-lg font-extrabold text-foreground">{t("walletPage.paymentPendingTitle")}</p>
                        <p className="mx-auto max-w-xs text-sm leading-relaxed text-muted-foreground">
                          {t("walletPage.paymentPendingBody")}
                        </p>
                      </div>
                      <p className="rounded-lg bg-muted/50 px-4 py-2 text-sm font-bold tabular-nums text-foreground" dir="ltr">
                        {formatSAR(payAmountSar, { withSymbol: false })} {t("common.sar")}
                      </p>
                    </div>
                  ) : (
                    <div className="flex flex-col items-center justify-center gap-4 py-8 text-center">
                      <div className="flex h-20 w-20 items-center justify-center rounded-full bg-red-100 text-red-600 dark:bg-red-500/15 dark:text-red-400">
                        <AlertCircle className="h-10 w-10" aria-hidden="true" />
                      </div>
                      <div className="space-y-1">
                        <p className="text-lg font-extrabold text-foreground">{t("walletPage.paymentFailedTitle")}</p>
                        <p className="text-sm leading-relaxed text-muted-foreground">{t("walletPage.paymentFailedBody")}</p>
                      </div>
                      {paymentNotice && (
                        <p className="max-w-xs break-words rounded-lg bg-muted/50 p-2 text-[11px] leading-relaxed text-muted-foreground">
                          {paymentNotice}
                        </p>
                      )}
                    </div>
                  )
                ) : (
                <>
                <div className="space-y-2">
                  <Label>{t("walletPage.amountSarLabel")}</Label>
                  <Input
                    type="number"
                    min="10"
                    value={amount}
                    onChange={(e) => setAmount(e.target.value)}
                    placeholder="100"
                    dir="ltr"
                  />
                  <div className="flex gap-2 flex-wrap pt-1">
                    {[50, 100, 250, 500, 1000].map((v) => (
                      <button
                        key={v}
                        type="button"
                        onClick={() => setAmount(String(v))}
                        className="min-h-9 rounded-full border border-border bg-muted/40 px-3 py-1 text-xs hover:border-primary/40 hover:bg-primary/5"
                      >
                        {v} {t("common.sar")}
                      </button>
                    ))}
                  </div>
                  <p className="text-[10px] text-muted-foreground">{t("walletPage.minTopupHint")}</p>
                </div>
                <RadioGroup
                  value={method}
                  onValueChange={(v) => {
                    setMethod(v as "card" | "bank_transfer");
                    if (v === "bank_transfer") void loadCompanyBankInfo();
                  }}
                  className="space-y-2"
                >
                  <label
                    htmlFor="card"
                    className={`flex items-center gap-3 rounded-xl border-2 p-3 cursor-pointer transition-all ${
                      method === "card"
                        ? "border-primary bg-primary/5"
                        : "border-border"
                    }`}
                  >
                    <RadioGroupItem value="card" id="card" />
                    <CreditCard className="h-5 w-5 text-primary" />
                    <div>
                      <p className="text-sm font-medium">{t("walletPage.madaVisaTitle")}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {t("walletPage.madaVisaDesc")}
                      </p>
                    </div>
                  </label>
                  <label
                    htmlFor="bank"
                    className={`flex items-center gap-3 rounded-xl border-2 p-3 cursor-pointer transition-all ${
                      method === "bank_transfer"
                        ? "border-primary bg-primary/5"
                        : "border-border"
                    }`}
                  >
                    <RadioGroupItem value="bank_transfer" id="bank" />
                    <Banknote className="h-5 w-5 text-primary" />
                    <div>
                      <p className="text-sm font-medium">{t("walletPage.bankTransferTitle")}</p>
                      <p className="text-[11px] text-muted-foreground">
                        {t("walletPage.bankTransferDesc")}
                      </p>
                    </div>
                  </label>
                </RadioGroup>

                {/* Card sub-method — only real Moyasar methods (creditcard / applepay). */}
                {method === "card" && (
                  <div className="space-y-2">
                    <div className="grid grid-cols-2 gap-2">
                      {([
                        { id: "card", label: t("walletPage.madaVisaTitle"), icon: CreditCard },
                        { id: "apple_pay", label: t("walletPage.applePay"), icon: Apple },
                      ] as const).map((opt) => {
                        const Icon = opt.icon;
                        const active = cardMethod === opt.id;
                        return (
                          <button
                            key={opt.id}
                            type="button"
                            onClick={() => setCardMethod(opt.id)}
                            className={cn(
                              "flex min-h-11 items-center gap-2 rounded-lg border-2 px-3 py-2.5 text-xs font-medium transition-all",
                              active
                                ? "border-primary bg-primary/5 text-primary"
                                : "border-border text-muted-foreground hover:border-primary/40"
                            )}
                          >
                            <Icon className="h-4 w-4 shrink-0" />
                            {opt.label}
                          </button>
                        );
                      })}
                    </div>
                    <p className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Lock className="h-3.5 w-3.5 shrink-0 text-emerald-600" />
                      {t("walletPage.secureNote")}
                    </p>
                  </div>
                )}

                {/* Prominent amount summary before paying (card flow). */}
                {method === "card" && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-border bg-muted/30 px-3 py-2.5">
                    <span className="text-xs font-medium text-muted-foreground">{t("walletPage.amountSummaryLabel")}</span>
                    <span className="text-lg font-extrabold tabular-nums text-foreground" dir="ltr">
                      {formatSAR(Number(amount) || 0, { withSymbol: false })} {t("common.sar")}
                    </span>
                  </div>
                )}

                {/* NEW: bank transfer details — company account + customer saved account + reference */}
                {method === "bank_transfer" && (
                  <div className="space-y-3 rounded-xl border border-border bg-muted/20 p-3">
                    <p className="text-xs font-semibold text-foreground">{t("walletPage.transferToMasarAccount")}</p>
                    {demoMode && (
                      <div role="status" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        {locale === "ar"
                          ? "الوضع التجريبي لا يعرض بيانات حساب حقيقية ولا يسمح بإرسال تحويل بنكي."
                          : "Demo mode has no real bank account details and does not allow bank transfers."}
                      </div>
                    )}
                    {!demoMode && bankInfoLoading && (
                      <p role="status" className="text-xs text-muted-foreground">
                        {locale === "ar" ? "جارٍ تحميل بيانات التحويل الرسمية…" : "Loading official transfer details…"}
                      </p>
                    )}
                    {!demoMode && bankInfoError && !bankInfoLoading && (
                      <div role="alert" className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                        <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        <span>
                          {locale === "ar"
                            ? "تعذر جلب بيانات الحساب من الخادم. لا تحوّل إلى بيانات غير معروضة هنا."
                            : "Could not load the account details from the server. Do not transfer using unverified details."}
                          <button type="button" className="ms-2 font-semibold underline" onClick={() => void loadCompanyBankInfo()}>
                            {locale === "ar" ? "إعادة المحاولة" : "Retry"}
                          </button>
                        </span>
                      </div>
                    )}
                    {!demoMode && companyBankInfo && (
                    <div className="rounded-lg bg-card border border-border p-3 space-y-1.5 text-xs">
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">{t("walletPage.bankLabel")}</span>
                        <span className="font-medium text-foreground">{companyBankInfo.bankName}</span>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">{t("walletPage.beneficiaryNameLabel")}</span>
                        <span className="font-medium text-foreground">{companyBankInfo.accountName}</span>
                      </div>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-muted-foreground">{t("walletPage.ibanLabel")}</span>
                        <button
                          type="button"
                          onClick={handleCopyIban}
                          className="flex items-center gap-1 font-mono text-primary hover:underline"
                          dir="ltr"
                        >
                          {companyBankInfo.iban}
                          {copiedIban ? (
                            <Check className="h-3 w-3 text-emerald-600" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                        </button>
                      </div>
                      <div className="flex justify-between gap-2">
                        <span className="text-muted-foreground">{t("walletPage.swiftLabel")}</span>
                        <span className="font-mono text-foreground" dir="ltr">{companyBankInfo.swiftCode}</span>
                      </div>
                    </div>
                    )}

                    {bankAccountsError ? (
                      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                        <span className="flex items-start gap-2">
                          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                          {t("walletPage.accountsLoadError")}
                        </span>
                        <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={loadBankAccounts}>
                          {t("common.retry")}
                        </Button>
                      </div>
                    ) : bankAccounts.length === 0 ? (
                      <div className="rounded-lg border border-amber-200 bg-amber-50 p-2.5 text-[11px] text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 flex items-start gap-2">
                        <AlertCircle className="h-3.5 w-3.5 mt-0.5 shrink-0" />
                        {t("walletPage.noSavedBankAccountAlert")}
                      </div>
                    ) : (
                      <div className="space-y-1.5">
                        <Label className="text-xs">{t("walletPage.selectSourceBankAccount")}</Label>
                        <Select value={selectedBankAccountId} onValueChange={setSelectedBankAccountId}>
                          <SelectTrigger className="h-9 text-xs">
                            <SelectValue placeholder={t("walletPage.selectSavedAccountPlaceholder")} />
                          </SelectTrigger>
                          <SelectContent>
                            {bankAccounts.map((a) => (
                              <SelectItem key={a.id} value={a.id}>
                                {a.bankName} ••{a.iban.slice(-4)}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      </div>
                    )}

                    <div className="space-y-1.5">
                      <Label htmlFor="bank-ref" className="text-xs">{t("walletPage.transferRefNumberLabel")}</Label>
                      <Input
                        id="bank-ref"
                        value={referenceNumber}
                        onChange={(e) => setReferenceNumber(e.target.value)}
                        placeholder={t("walletPage.transferRefPlaceholder")}
                        dir="ltr"
                        className="h-9 text-xs"
                      />
                      <p className="text-[10px] text-muted-foreground">
                        {t("walletPage.passwordRequiredForTransferHint")}
                      </p>
                    </div>
                  </div>
                )}
                </>)}
              </div>
              <DialogFooter>
                {paymentStep !== "done" && paymentStep !== "pending" && (
                  <Button
                    variant="outline"
                    onClick={() => setOpen(false)}
                    disabled={busy}
                  >
                    {t("common.cancel")}
                  </Button>
                )}
                {(paymentStep === "amount" || paymentStep === "creating") && (
                  <Button
                    onClick={() => {
                      if (paymentStep === "amount") void handleTopup();
                    }}
                    disabled={
                      paymentStep === "creating" ||
                      busy ||
                      (method === "bank_transfer" &&
                        (demoMode || bankInfoLoading || !companyBankInfo?.iban))
                    }
                    className="gap-2"
                  >
                    {paymentStep === "creating" || busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <Lock className="h-4 w-4" />
                    )}
                    {method === "card"
                      ? paymentStep === "creating"
                        ? t("walletPage.payingBtn")
                        : t("walletPage.payNowBtn")
                      : t("walletPage.confirmTopupBtn")}
                  </Button>
                )}
                {paymentStep === "failed" && (
                  <Button onClick={retryPayment} disabled={busy} className="gap-2">
                    {busy ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <RotateCcw className="h-4 w-4" />
                    )}
                    {t("walletPage.retryPaymentBtn")}
                  </Button>
                )}
                {(paymentStep === "done" || paymentStep === "pending") && (
                  <Button onClick={() => setOpen(false)}>{t("common.close")}</Button>
                )}
              </DialogFooter>
            </DialogContent>
          </Dialog>
                <Button size="sm" variant="secondary" className="h-9 min-w-0 flex-1 gap-1.5 rounded-xl border border-white/15 bg-white/10 px-2 text-xs font-semibold text-white shadow-sm hover:bg-white/20 sm:h-10 sm:px-4 sm:text-sm" onClick={openWithdraw} disabled={balance <= 0}>
                  <ArrowDownToLine className="h-4 w-4 shrink-0" /><span className="truncate">{t("walletPage.withdrawBalanceBtn")}</span>
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>

      {/* COD info banner */}
      {codPending > 0 && (
        <div className="flex items-start gap-3 rounded-xl border border-primary/20 bg-primary/5 p-4">
          <Info className="h-5 w-5 text-primary shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-medium text-foreground">
              {t("walletPage.codPendingBannerTitle", { amount: formatSAR(codPending) })}
            </p>
            <p className="text-xs text-muted-foreground mt-0.5">
              {t("walletPage.codPendingBannerDesc")}
            </p>
          </div>
        </div>
      )}

      {/* NEW: Saved bank accounts management */}
      <Card>
        <CardContent className="p-4">
          <SavedBankAccounts token={token} />
        </CardContent>
      </Card>

      {/* NEW: Monthly summary cards — show totals for the filtered period */}
      <SummaryCards transactions={filteredTransactions} />

      {/* Transactions */}
      <Card>
        <CardContent className="p-0">
          <div className="p-4 border-b border-border">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <h2 className="text-base font-semibold text-foreground">{t("walletPage.transactionsTitle")}</h2>
                <p className="text-xs text-muted-foreground mt-1">{t("walletPage.transactionsSubtitle")}</p>
              </div>
              <div className="flex items-center gap-2">
                <Select value={period} onValueChange={setPeriod}>
                  <SelectTrigger className="sm:w-56">
                    <SelectValue placeholder={t("walletPage.periods.all")} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="all">{t("walletPage.periods.all")}</SelectItem>
                    <SelectItem value="today">{t("walletPage.periods.today")}</SelectItem>
                    <SelectItem value="month">{t("walletPage.periods.month")}</SelectItem>
                    <SelectItem value="cod">{t("walletPage.periods.cod")}</SelectItem>
                    <SelectItem value="custom">{t("walletPage.periods.custom")}</SelectItem>
                  </SelectContent>
                </Select>
                {/* NEW: Export/Print button with 31-day limit rule */}
                <PrintReportButton
                  transactions={filteredTransactions}
                  period={period}
                  dateFrom={dateFrom}
                  dateTo={dateTo}
                />
              </div>
            </div>
            {period === "custom" && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 mt-3">
                <div className="space-y-1">
                  <Label htmlFor="wallet-date-from" className="text-xs">{t("walletPage.fromDateLabel")}</Label>
                  <Input id="wallet-date-from" type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} />
                </div>
                <div className="space-y-1">
                  <Label htmlFor="wallet-date-to" className="text-xs">{t("walletPage.toDateLabel")}</Label>
                  <Input id="wallet-date-to" type="date" min={dateFrom || undefined} value={dateTo} onChange={(e) => setDateTo(e.target.value)} />
                </div>
              </div>
            )}
          </div>
          {loading ? (
            <LoadingState message={t("walletPage.loadingTransactions")} className="py-12" />
          ) : error ? (
            <ErrorState message={error} onRetry={reload} className="py-12" />
          ) : filteredTransactions.length === 0 ? (
            <EmptyState
              title={transactions.length === 0 ? t("walletPage.emptyTransactions") : t("walletPage.emptyTransactionsFiltered")}
              description={transactions.length === 0 ? t("walletPage.emptyTransactionsDesc") : t("walletPage.emptyTransactionsFilteredDesc")}
              icon={Banknote}
              className="py-12"
            />
          ) : (
            <>
              <ul className="divide-y divide-border">
                {paginatedTransactions.map((tx) => {
                  const dir = (tx.direction ?? "").toUpperCase();
                  const isIn =
                    dir === "IN" || dir === "CREDIT" || tx.direction === "in";
                  const amountVal = tx.amountHal
                    ? halToSar(tx.amountHal)
                    : (tx.amount ?? 0);
                  return (
                    <li
                      key={tx.id}
                      className="flex items-center gap-3 p-4 hover:bg-muted/30 transition-colors"
                    >
                      <div
                        className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-lg ${
                          isIn
                            ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/10 dark:text-emerald-300"
                            : "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300"
                        }`}
                      >
                        {isIn ? (
                          <ArrowDownLeft className="h-5 w-5" />
                        ) : (
                          <ArrowUpRight className="h-5 w-5" />
                        )}
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-sm font-medium text-foreground truncate">
                          {tx.description ??
                            tx.descriptionAr ??
                            labelForType(tx.type)}
                        </p>
                        <p className="text-[11px] text-muted-foreground">
                          {formatDateTime(tx.createdAt)}
                          {tx.reference ? ` • ${tx.reference}` : ""}
                          {tx.status ? ` • ${tx.status}` : ""}
                        </p>
                      </div>
                      <div className="text-end shrink-0">
                        <p
                          className={`text-sm font-bold tabular-nums ${
                            isIn ? "text-emerald-600" : "text-red-600"
                          }`}
                          dir="ltr"
                        >
                          {isIn ? "+" : "−"}
                          {formatSAR(amountVal, { withSymbol: false })}
                        </p>
                        <p className="text-[10px] text-muted-foreground">
                          {tx.balanceAfterHal
                            ? t("walletPage.balanceAfterPrefix", {
                                amount: formatSAR(halToSar(tx.balanceAfterHal), { withSymbol: false }),
                              })
                            : tx.balanceAfter
                            ? t("walletPage.balanceAfterPrefix", {
                                amount: formatSAR(tx.balanceAfter, { withSymbol: false }),
                              })
                            : ""}
                        </p>
                      </div>
                    </li>
                  );
                })}
              </ul>
              {/* NEW: pagination controls for the transactions table */}
              {txTotalPages > 1 && (
                <div className="flex items-center justify-center gap-3 py-4 border-t border-border">
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={txPrevPage}
                    disabled={!txHasPrev}
                    className="gap-1.5"
                  >
                    <ChevronLeft className="h-3.5 w-3.5 rtl-flip" />
                    {t("common.previous")}
                  </Button>
                  <span className="text-xs text-muted-foreground tabular-nums">
                    {t("common.pageOf", { page: txPage, total: txTotalPages })}
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={txNextPage}
                    disabled={!txHasNext}
                    className="gap-1.5"
                  >
                    {t("common.next")}
                    <ChevronRight className="h-3.5 w-3.5 rtl-flip" />
                  </Button>
                </div>
              )}
            </>
          )}
        </CardContent>
      </Card>

      {/* NEW: Withdraw dialog */}
      <Dialog open={withdrawOpen} onOpenChange={setWithdrawOpen}>
        <DialogContent className="max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <ArrowDownToLine className="h-5 w-5 text-primary" />
              {t("walletPage.withdrawDialogTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="rounded-lg bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-800 dark:bg-emerald-500/10 dark:border-emerald-500/30 dark:text-emerald-200">
              {t("walletPage.availableForWithdraw")}{" "}
              <span className="font-bold" dir="ltr">{formatSAR(balance)}</span>
            </div>
            <div className="space-y-2">
              <Label htmlFor="withdraw-amount">{t("walletPage.withdrawAmountLabel")}</Label>
              <Input
                id="withdraw-amount"
                type="number"
                min="1"
                max={balance || undefined}
                value={withdrawAmount}
                onChange={(e) => setWithdrawAmount(e.target.value)}
                placeholder={String(balance || 0)}
                dir="ltr"
              />
            </div>
            {bankAccountsError ? (
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200">
                <span className="flex items-start gap-2">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  {t("walletPage.accountsLoadError")}
                </span>
                <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={loadBankAccounts}>
                  {t("common.retry")}
                </Button>
              </div>
            ) : bankAccounts.length === 0 ? (
              <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 dark:border-amber-500/30 dark:bg-amber-500/10 dark:text-amber-200 flex items-start gap-2">
                <AlertCircle className="h-4 w-4 mt-0.5 shrink-0" />
                <span>
                  {t("walletPage.noSavedAccountForWithdraw")}
                </span>
              </div>
            ) : (
              <div className="space-y-2">
                <Label htmlFor="withdraw-account">{t("walletPage.receivingBankAccountLabel")}</Label>
                <Select value={withdrawBankAccountId} onValueChange={setWithdrawBankAccountId}>
                  <SelectTrigger id="withdraw-account">
                    <SelectValue placeholder={t("walletPage.selectSavedAccountPlaceholder")} />
                  </SelectTrigger>
                  <SelectContent>
                    {bankAccounts.map((a) => (
                      <SelectItem key={a.id} value={a.id}>
                        {a.bankName} ••{a.iban.slice(-4)}
                        {a.isDefault ? t("walletPage.defaultAccountSuffix") : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            )}
            <p className="text-[11px] text-muted-foreground">
              {t("walletPage.passwordRequiredForWithdrawHint")}
            </p>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setWithdrawOpen(false)} disabled={withdrawBusy}>
              {t("common.cancel")}
            </Button>
            <Button
              onClick={() => {
                if (Number(withdrawAmount) > balance) {
                  toast.error(t("walletPage.errors.amountExceedsBalance"));
                  return;
                }
                if (!withdrawBankAccountId) {
                  toast.error(t("walletPage.errors.selectReceivingAccountShort"));
                  return;
                }
                setPasswordAction("withdraw");
                setPasswordModalOpen(true);
              }}
              disabled={withdrawBusy || balance <= 0 || bankAccounts.length === 0 || !withdrawAmount}
              className="gap-2"
            >
              {withdrawBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <ShieldCheck className="h-4 w-4" />}
              {t("walletPage.confirmWithdrawRequestBtn")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* NEW: password confirmation gate for withdrawals and bank-transfer topups */}
      <PasswordConfirmModal
        open={passwordModalOpen}
        onOpenChange={(o) => {
          setPasswordModalOpen(o);
          if (!o) setPasswordAction(null);
        }}
        token={token}
        actionDescription={
          passwordAction === "withdraw"
            ? t("walletPage.passwordConfirmWithdrawDesc")
            : passwordAction === "topup-bank"
              ? t("walletPage.passwordConfirmTopupBankDesc")
              : t("walletPage.passwordConfirmDefaultDesc")
        }
        onConfirmed={handlePasswordConfirmed}
      />
    </div>
  );
}

function labelForType(type?: string): string {
  if (!type) return tStatic("dashboard.recentTransactions.types.default");
  const t = type.toLowerCase();
  switch (t) {
    case "topup":
      return tStatic("dashboard.recentTransactions.types.topup");
    case "shipment":
      return tStatic("dashboard.recentTransactions.types.shipment");
    case "refund":
      return tStatic("dashboard.recentTransactions.types.refund");
    case "cod":
      return tStatic("dashboard.recentTransactions.types.cod");
    case "fee":
      return tStatic("dashboard.recentTransactions.types.fee");
    case "adjustment":
      return tStatic("dashboard.recentTransactions.types.adjustment");
    default:
      return tStatic("dashboard.recentTransactions.types.default");
  }
}

/* ============================================================================
 * NEW: SummaryCards — monthly/daily financial summary for the filtered period.
 * Shows: total topups, total shipping spend, pending COD, weight surcharges.
 * ==========================================================================*/
function SummaryCards({ transactions }: { transactions: WalletTransaction[] }) {
  const { t } = useTranslation();

  const totalTopups = transactions
    .filter((tx) => (tx.type ?? "").toLowerCase() === "topup" && (tx.direction ?? "").toUpperCase() === "IN")
    .reduce((sum, tx) => sum + (tx.amountHal ? halToSar(tx.amountHal) : tx.amount ?? 0), 0);
  const topupsCount = transactions.filter(
    (tx) => (tx.type ?? "").toLowerCase() === "topup" && (tx.direction ?? "").toUpperCase() === "IN"
  ).length;

  const totalShipping = transactions
    .filter((tx) => (tx.type ?? "").toLowerCase() === "shipment" && (tx.direction ?? "").toUpperCase() === "OUT")
    .reduce((sum, tx) => sum + (tx.amountHal ? halToSar(tx.amountHal) : tx.amount ?? 0), 0);

  const pendingCOD = transactions
    .filter((tx) => (tx.type ?? "").toLowerCase() === "cod" && (tx.direction ?? "").toUpperCase() === "IN")
    .reduce((sum, tx) => sum + (tx.amountHal ? halToSar(tx.amountHal) : tx.amount ?? 0), 0);

  const weightSurcharges = transactions
    .filter((tx) => (tx.type ?? "").toLowerCase() === "fee" || (tx.type ?? "").toLowerCase() === "adjustment")
    .reduce((sum, tx) => sum + (tx.amountHal ? halToSar(tx.amountHal) : tx.amount ?? 0), 0);

  const cards = [
    {
      label: t("walletPage.summary.totalTopups"),
      value: totalTopups,
      count: topupsCount,
      icon: ArrowDownLeft,
      bg: "bg-emerald-50 dark:bg-emerald-500/10",
      color: "text-emerald-600 dark:text-emerald-300",
    },
    {
      label: t("walletPage.summary.shippingExpenses"),
      value: totalShipping,
      icon: ArrowUpRight,
      bg: "bg-blue-50 dark:bg-blue-500/10",
      color: "text-blue-600 dark:text-blue-300",
    },
    {
      label: t("walletPage.summary.pendingCod"),
      value: pendingCOD,
      icon: Clock,
      bg: "bg-amber-50 dark:bg-amber-500/10",
      color: "text-amber-600 dark:text-amber-300",
    },
    {
      label: t("walletPage.summary.overweightDeductions"),
      value: weightSurcharges,
      icon: TrendingUp,
      bg: "bg-rose-50 dark:bg-rose-500/10",
      color: "text-rose-600 dark:text-rose-300",
    },
  ];

  return (
    <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
      {cards.map((c) => {
        const Icon = c.icon;
        return (
          <Card key={c.label} className="shadow-card-soft">
            <CardContent className="p-4">
              <div className={cn("flex h-9 w-9 items-center justify-center rounded-lg mb-3", c.bg, c.color)}>
                <Icon className="h-4 w-4" />
              </div>
              <p className="text-[11px] text-muted-foreground mb-1 truncate">{c.label}</p>
              <p className="text-lg font-bold text-foreground tabular-nums" dir="ltr">
                {formatSAR(c.value, { withSymbol: false })}
                <span className="text-xs font-normal text-muted-foreground ms-1">{t("common.sar")}</span>
              </p>
              {"count" in c && c.count !== undefined && (
                <p className="text-[10px] text-muted-foreground mt-0.5">{t("walletPage.summary.operationsCount", { count: c.count })}</p>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}

/* ============================================================================
 * NEW: PrintReportButton — exports CSV / prints transactions, but enforces
 * the 31-day rule: if the selected period exceeds 31 days, shows a message
 * directing the user to contact admin for the official financial report.
 * ==========================================================================*/
function PrintReportButton({
  transactions,
  period,
  dateFrom,
  dateTo,
}: {
  transactions: WalletTransaction[];
  period: string;
  dateFrom: string;
  dateTo: string;
}) {
  const [showLimitDialog, setShowLimitDialog] = useState(false);
  const { t, locale } = useTranslation();

  const getPeriodDays = (): number => {
    if (period === "today") return 1;
    if (period === "month") return 30;
    if (period === "custom" && dateFrom && dateTo) {
      const from = new Date(dateFrom);
      const to = new Date(dateTo);
      const diff = Math.ceil((to.getTime() - from.getTime()) / 86400000) + 1;
      return diff;
    }
    if (period === "all") {
      if (transactions.length === 0) return 0;
      const dates = transactions
        .map((tx) => tx.createdAt ? new Date(tx.createdAt).getTime() : 0)
        .filter(Boolean);
      if (dates.length === 0) return 0;
      const span = Math.ceil((Math.max(...dates) - Math.min(...dates)) / 86400000) + 1;
      return span;
    }
    return 31;
  };

  const handleExport = () => {
    const days = getPeriodDays();
    if (days > 31) {
      setShowLimitDialog(true);
      return;
    }
    const dateLocale = locale === "en" ? "en-US" : "ar-SA";
    const headers = [
      t("walletPage.csvHeaders.date"),
      t("walletPage.csvHeaders.type"),
      t("walletPage.csvHeaders.direction"),
      t("walletPage.csvHeaders.amount"),
      t("walletPage.csvHeaders.description"),
      t("walletPage.csvHeaders.reference"),
      t("walletPage.csvHeaders.balanceAfter"),
    ];
    const rows = transactions.map((tx) => [
      tx.createdAt ? new Date(tx.createdAt).toLocaleString(dateLocale) : "",
      tx.type ?? "",
      tx.direction ?? "",
      String(tx.amountHal ? halToSar(tx.amountHal) : tx.amount ?? 0),
      tx.description ?? tx.descriptionAr ?? "",
      tx.reference ?? "",
      String(tx.balanceAfterHal ? halToSar(tx.balanceAfterHal) : tx.balanceAfter ?? 0),
    ]);
    const csv = [headers, ...rows].map((r) => r.map((c) => `"${c}"`).join(",")).join("\n");
    const blob = new Blob(["\ufeff" + csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `masarx-wallet-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success(t("walletPage.reportExportedToast"));
  };

  return (
    <>
      <Button size="sm" variant="outline" className="gap-1.5" onClick={handleExport}>
        <Download className="h-3.5 w-3.5" />
        {t("common.export")}
      </Button>
      <Dialog open={showLimitDialog} onOpenChange={setShowLimitDialog}>
        <DialogContent className="max-w-md" aria-describedby={undefined}>
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-base">
              <AlertCircle className="h-5 w-5 text-amber-500" />
              {t("walletPage.printLimitDialogTitle")}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <p className="text-sm font-semibold text-foreground">
              {t("walletPage.printLimitExceededText")}
            </p>
            <p className="text-xs text-muted-foreground leading-relaxed">
              {t("walletPage.printLimitContactAdminDesc")}
            </p>
            <div className="flex items-center gap-2 pt-2">
              <Button
                className="flex-1 gap-2"
                onClick={() => {
                  window.location.href = "mailto:support@masarx.sa?subject=Official%20Financial%20Report%20Request";
                }}
              >
                <Receipt className="h-4 w-4" />
                {t("walletPage.contactAdminBtn")}
              </Button>
              <Button variant="outline" onClick={() => setShowLimitDialog(false)}>
                {t("common.close")}
              </Button>
            </div>
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
