"use client";

import { useEffect, useRef, useState } from "react";
import {
  Printer,
  FileText,
  Receipt,
  Share2,
  X,
  Copy,
  Check,
  Download,
  Loader2,
} from "lucide-react";
import { useAuth } from "@/hooks/useAuth";
import { BarcodeSvg } from "@/components/common/BarcodeSvg";
import { LogoMark } from "@/components/brand/Logo";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { formatSAR, halToSar, formatDate } from "@/lib/format";
import { invoicesApi, proxifyBackendUrl } from "@/lib/api/services";
import { buildWaybillPdf, type WaybillPdfFormat } from "@/lib/waybillPdf";
import { useTranslation } from "@/i18n";
import type { Invoice, Shipment } from "@/types/api";

interface AwbWaybillModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  shipment: Shipment | null;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

/** Shipment.weight is displayed as kg in the existing demo contract;
 * weightGrams is the explicit gram value and always takes precedence. */
function resolveWeightKg(shipment: Shipment): number | null {
  if (isFiniteNumber(shipment.weightGrams) && shipment.weightGrams >= 0) {
    return shipment.weightGrams / 1000;
  }
  if (isFiniteNumber(shipment.weight) && shipment.weight >= 0) {
    return shipment.weight;
  }
  const packages = shipment.packages ?? [];
  if (!packages.length) return null;
  const packageWeight = packages.reduce((total, item) => {
    const quantity = isFiniteNumber(item.quantity) && item.quantity > 0 ? item.quantity : 1;
    if (isFiniteNumber(item.weightGrams) && item.weightGrams >= 0) {
      return total + (item.weightGrams / 1000) * quantity;
    }
    if (isFiniteNumber(item.weight) && item.weight >= 0) {
      return total + item.weight * quantity;
    }
    return total;
  }, 0);
  return packageWeight > 0 ? packageWeight : null;
}

function resolvePieces(shipment: Shipment): number {
  if (isFiniteNumber(shipment.pieces) && shipment.pieces > 0) return shipment.pieces;
  if (isFiniteNumber(shipment.quantity) && shipment.quantity > 0) return shipment.quantity;
  const packageCount = (shipment.packages ?? []).reduce((total, item) => {
    return total + (isFiniteNumber(item.quantity) && item.quantity > 0 ? item.quantity : 1);
  }, 0);
  return packageCount || 1;
}

function resolveCostSar(shipment: Shipment): number | null {
  if (isFiniteNumber(shipment.totalHal) && shipment.totalHal >= 0) {
    return halToSar(shipment.totalHal);
  }
  if (isFiniteNumber(shipment.price) && shipment.price >= 0) return shipment.price;
  return null;
}

function resolveCodSar(shipment: Shipment): number | null {
  if (isFiniteNumber(shipment.codAmountHal) && shipment.codAmountHal >= 0) {
    return halToSar(shipment.codAmountHal);
  }
  if (isFiniteNumber(shipment.codAmount) && shipment.codAmount >= 0) return shipment.codAmount;
  return null;
}

function getValidUrl(value: unknown): string | null {
  // Backend-relative URLs (e.g. "/api/v1/invoices/123/print?sig=...") must be
  // routed through the local proxy, otherwise the browser opens them on the
  // frontend host and gets a 404. `proxifyBackendUrl` handles both relative
  // and absolute https URLs.
  return proxifyBackendUrl(typeof value === "string" ? value : null);
}

function downloadBlob(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = fileName;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

function safeFilePart(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 64) || "shipment";
}

export function AwbWaybillModal({
  open,
  onOpenChange,
  shipment,
}: AwbWaybillModalProps) {
  const { token } = useAuth();
  const [printMode, setPrintMode] = useState<WaybillPdfFormat | null>(null);
  const [copied, setCopied] = useState(false);
  const [pdfBusy, setPdfBusy] = useState(false);
  const [invoiceBusy, setInvoiceBusy] = useState(false);
  const printRootRef = useRef<HTMLDivElement | null>(null);
  const printStyleRef = useRef<HTMLStyleElement | null>(null);
  const printFallbackRef = useRef<number | null>(null);
  const { t, dir } = useTranslation();

  useEffect(() => {
    const cleanupPrint = () => {
      printRootRef.current?.remove();
      printRootRef.current = null;
      printStyleRef.current?.remove();
      printStyleRef.current = null;
      if (printFallbackRef.current !== null) {
        window.clearTimeout(printFallbackRef.current);
        printFallbackRef.current = null;
      }
      setPrintMode(null);
    };
    window.addEventListener("afterprint", cleanupPrint);
    return () => {
      window.removeEventListener("afterprint", cleanupPrint);
      printRootRef.current?.remove();
      printStyleRef.current?.remove();
      if (printFallbackRef.current !== null) window.clearTimeout(printFallbackRef.current);
    };
  }, []);

  if (!shipment) return null;

  const actualTrackingNumber =
    typeof shipment.trackingNumber === "string" ? shipment.trackingNumber.trim() : "";
  const hasTrackingNumber = actualTrackingNumber.length > 0;
  // The shipment id is only a clearly marked fallback reference, never a newly
  // invented tracking number. The backend remains the source of tracking IDs.
  const trackingNumber = actualTrackingNumber || shipment.id;
  const totalSar = resolveCostSar(shipment);
  const weightKg = resolveWeightKg(shipment);
  const pieces = resolvePieces(shipment);
  const codAmount = resolveCodSar(shipment);
  const isCOD = shipment.paymentMode === "COD" || shipment.paymentMethod === "COD";
  const none = t("common.none");
  const carrier = shipment.carrierNameAr ?? shipment.carrierName ?? shipment.carrier ?? none;
  const service = shipment.serviceType ?? shipment.serviceCode ?? none;
  const issueDate = shipment.createdAt ? formatDate(shipment.createdAt) : none;
  const priceLabel = totalSar === null ? none : formatSAR(totalSar, { unit: "sar" });
  const weightLabel = weightKg === null ? none : `${weightKg.toFixed(2)} ${t("common.kg")}`;
  const piecesLabel = String(pieces);
  const paymentValue = isCOD
    ? t("awbModal.codBadge", { amount: codAmount === null ? none : formatSAR(codAmount, { unit: "sar" }) })
    : t("awbModal.prepaidBadge");

  const buildPdfData = (format: WaybillPdfFormat) => ({
    format,
    direction: dir,
    trackingNumber,
    brandName: t("common.brandName"),
    brandSubtitle: t("common.brandNameEn"),
    title: t("awbModal.title"),
    carrierLabel: t("awbModal.carrierLabel"),
    carrier,
    paymentLabel: t("awbModal.paymentLabel"),
    paymentValue,
    senderLabel: t("awbModal.senderFrom"),
    receiverLabel: t("awbModal.receiverTo"),
    nameLabel: t("awbModal.name"),
    phoneLabel: t("awbModal.phone"),
    cityLabel: t("awbModal.city"),
    addressLabel: t("awbModal.address"),
    trackingLabel: hasTrackingNumber ? t("awbModal.trackingNumberLabel") : t("awbModal.trackingReferenceFallback"),
    weightLabel: t("awbModal.weight"),
    piecesLabel: t("awbModal.piecesCount"),
    serviceLabel: t("awbModal.serviceType"),
    costLabel: t("awbModal.cost"),
    issueDateLabel: t("awbModal.issueDate", { date: issueDate }),
    rights: t("awbModal.footerRights"),
    senderName: shipment.senderName ?? none,
    senderPhone: shipment.senderPhone ?? none,
    senderCity: shipment.senderCity ?? none,
    senderAddress: shipment.senderAddress ?? none,
    receiverName: shipment.receiverName ?? none,
    receiverPhone: shipment.receiverPhone ?? none,
    receiverCity: shipment.receiverCity ?? none,
    receiverAddress: shipment.receiverAddress ?? none,
    weight: weightLabel,
    pieces: piecesLabel,
    service,
    cost: priceLabel,
  });

  const handleCopyTracking = async () => {
    try {
      await navigator.clipboard.writeText(trackingNumber);
      setCopied(true);
      toast.success(t("awbModal.copiedWaybillToast"));
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      toast.error(t("common.copyFailed"));
    }
  };

  const cleanupPrint = () => {
    printRootRef.current?.remove();
    printRootRef.current = null;
    printStyleRef.current?.remove();
    printStyleRef.current = null;
    if (printFallbackRef.current !== null) {
      window.clearTimeout(printFallbackRef.current);
      printFallbackRef.current = null;
    }
    setPrintMode(null);
  };

  const handlePrint = (mode: WaybillPdfFormat) => {
    const source = document.querySelector<HTMLElement>(".awb-print-area");
    if (!source) {
      toast.error(t("awbModal.printUnavailableToast"));
      return;
    }
    cleanupPrint();
    setPrintMode(mode);

    const root = document.createElement("div");
    root.className = `awb-print-root awb-print-root--${mode}`;
    root.appendChild(source.cloneNode(true));
    document.body.appendChild(root);
    printRootRef.current = root;

    const style = document.createElement("style");
    style.id = "awb-print-style";
    style.textContent = `
      .awb-print-root { position: fixed; left: -100000px; top: 0; width: 0; height: 0; overflow: hidden; }
      @media print {
        ${mode === "thermal" ? "@page { size: 4in 6in; margin: 0; }" : "@page { size: A4; margin: 12mm; }"}
        html, body { margin: 0 !important; padding: 0 !important; background: #fff !important; }
        body > *:not(.awb-print-root) { display: none !important; }
        .awb-print-root { display: block !important; position: absolute !important; inset: 0 auto auto 0 !important; background: #fff !important; color: #111 !important; overflow: hidden !important; }
        .awb-print-root, .awb-print-root * { visibility: visible !important; box-sizing: border-box !important; -webkit-print-color-adjust: exact !important; print-color-adjust: exact !important; }
        .awb-print-root .no-print { display: none !important; }
        .awb-print-root .awb-print-area { margin: 0 !important; background: #fff !important; color: #111 !important; }
        .awb-print-root .awb-print-area * { color: #111 !important; border-color: #777 !important; }
        .awb-print-root .awb-print-area svg { max-width: 100% !important; }
        .awb-print-root--thermal { width: 4in !important; height: 6in !important; }
        .awb-print-root--thermal .awb-print-area { width: 4in !important; height: 6in !important; padding: .12in !important; overflow: hidden !important; }
        .awb-print-root--thermal .awb-header { margin-bottom: 7px !important; padding-bottom: 6px !important; gap: 5px !important; border-bottom-width: 1px !important; }
        .awb-print-root--thermal .awb-brand-mark { width: 28px !important; height: 28px !important; }
        .awb-print-root--thermal .awb-brand-title { font-size: 12px !important; }
        .awb-print-root--thermal .awb-brand-meta { font-size: 7px !important; letter-spacing: .05em !important; }
        .awb-print-root--thermal .awb-carrier-box { padding: 4px 6px !important; }
        .awb-print-root--thermal .awb-carrier-box p:last-child { font-size: 9px !important; }
        .awb-print-root--thermal .awb-barcode-block { margin-bottom: 8px !important; padding: 6px !important; border-radius: 4px !important; }
        .awb-print-root--thermal .awb-barcode-block svg { width: 100% !important; height: 46px !important; }
        .awb-print-root--thermal .awb-barcode-block button { display: none !important; }
        .awb-print-root--thermal .awb-parties-grid { gap: 6px !important; margin-bottom: 8px !important; }
        .awb-print-root--thermal .awb-party-card { padding: 6px !important; border-width: 1px !important; border-radius: 4px !important; }
        .awb-print-root--thermal .awb-party-card p { font-size: 8px !important; line-height: 1.25 !important; margin-bottom: 2px !important; }
        .awb-print-root--thermal .awb-party-card .awb-party-name { font-size: 9px !important; }
        .awb-print-root--thermal .awb-details-grid { gap: 4px !important; margin-bottom: 8px !important; }
        .awb-print-root--thermal .awb-detail-card { padding: 5px 3px !important; border-radius: 3px !important; }
        .awb-print-root--thermal .awb-detail-card p:first-child { font-size: 7px !important; }
        .awb-print-root--thermal .awb-detail-card p:last-child { font-size: 9px !important; overflow-wrap: anywhere !important; }
        .awb-print-root--thermal .awb-footer { padding-top: 5px !important; font-size: 7px !important; }
        .awb-print-root--a4 { width: 186mm !important; min-height: 273mm !important; }
        .awb-print-root--a4 .awb-print-area { width: 100% !important; min-height: 273mm !important; padding: 8mm !important; }
        .awb-print-root--a4 .awb-barcode-block svg { max-width: 100% !important; }
      }
    `;
    document.head.appendChild(style);
    printStyleRef.current = style;

    window.setTimeout(() => {
      try {
        // afterprint normally fires when the print dialog closes; this is a
        // defensive cleanup for browsers that do not dispatch that event.
        printFallbackRef.current = window.setTimeout(cleanupPrint, 60_000);
        window.print();
      } catch {
        cleanupPrint();
        toast.error(t("awbModal.printUnavailableToast"));
      }
    }, 80);
  };

  const handleDownloadPdf = async () => {
    setPdfBusy(true);
    try {
      const blob = await buildWaybillPdf(buildPdfData("a4"));
      downloadBlob(blob, `MasarX-Waybill-${safeFilePart(trackingNumber)}.pdf`);
      toast.success(t("awbModal.pdfDownloadedToast"));
    } catch (error) {
      console.error("Waybill PDF generation failed:", error);
      toast.error(t("awbModal.pdfGenerationFailedToast"));
    } finally {
      setPdfBusy(false);
    }
  };

  const buildShareText = () => t("awbModal.whatsappShareText", {
    trackingNumber,
    sender: shipment.senderName ?? none,
    receiver: shipment.receiverName ?? none,
    origin: shipment.senderCity ?? none,
    dest: shipment.receiverCity ?? none,
    carrier,
    status: shipment.status,
  });

  const handleSharePdf = async () => {
  setPdfBusy(true);

  const fileName = `MasarX-Waybill-${safeFilePart(trackingNumber)}.pdf`;

  try {
    const blob = await buildWaybillPdf(buildPdfData("a4"));

    if (
      typeof File === "function" &&
      typeof navigator.share === "function" &&
      typeof navigator.canShare === "function"
    ) {
      const file = new File([blob], fileName, {
        type: "application/pdf",
      });

      if (navigator.canShare({ files: [file] })) {
        try {
          await navigator.share({
            files: [file],
            title: t("awbModal.title"),
            text: buildShareText(),
          });

          toast.success(t("awbModal.pdfSharedToast"));
          return;
        } catch (shareError) {
          if (shareError instanceof Error && shareError.name === "AbortError") {
            return;
          }
          // عند تعذر المشاركة، ننتقل إلى التنزيل المحلي.
        }
      }
    }

    // تنزيل ملف PDF الحقيقي، ثم فتح مشاركة رسالة التتبع.
    downloadBlob(blob, fileName);

    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(buildShareText())}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");

    toast.info(t("awbModal.pdfShareFallbackToast"));
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") return;

    console.error("Waybill PDF sharing failed:", error);
    toast.error(t("awbModal.pdfShareFailedToast"));
  } finally {
    setPdfBusy(false);
  }
};

  const handleShareWhatsApp = () => {
    const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(buildShareText())}`;
    window.open(whatsappUrl, "_blank", "noopener,noreferrer");
  };

  const handleDownloadInvoice = async () => {
    if (!token) {
      toast.error(t("awbModal.invoiceDownloadFailedToast"));
      return;
    }
    setInvoiceBusy(true);
    const preopenedWindow = window.open("about:blank", "_blank");
    if (preopenedWindow) preopenedWindow.opener = null;

    try {
      const shipmentWithInvoice = shipment as Shipment & {
        invoiceId?: unknown;
        invoice?: { id?: unknown } | null;
      };
      const directInvoiceId =
        typeof shipmentWithInvoice.invoiceId === "string"
          ? shipmentWithInvoice.invoiceId
          : typeof shipmentWithInvoice.invoice?.id === "string"
            ? shipmentWithInvoice.invoice.id
            : null;

      let invoiceId = directInvoiceId;
      if (!invoiceId) {
        const response = await invoicesApi.list(token);
        const invoiceList = Array.isArray(response)
          ? response
          : Array.isArray((response as { data?: Invoice[] } | null)?.data)
            ? (response as { data: Invoice[] }).data
            : [];
        const matchingInvoice = invoiceList.find((invoice) =>
          invoice.shipmentId === shipment.id ||
          (!!hasTrackingNumber && invoice.trackingNumber === actualTrackingNumber)
        );
        invoiceId = matchingInvoice?.id ?? null;
      }

      if (!invoiceId) {
        preopenedWindow?.close();
        toast.info(t("awbModal.invoiceMissingToast"));
        return;
      }

      const pdfResponse = await invoicesApi.pdf(token, invoiceId);
      const pdfUrl = getValidUrl(pdfResponse?.url);
      if (!pdfUrl) {
        preopenedWindow?.close();
        toast.info(t("awbModal.invoiceUnavailableToast"));
        return;
      }

      if (preopenedWindow) preopenedWindow.location.href = pdfUrl;
      else {
        const opened = window.open(pdfUrl, "_blank", "noopener,noreferrer");
        if (!opened) toast.error(t("awbModal.popupBlockedToast"));
      }
    } catch (error) {
      preopenedWindow?.close();
      console.error("Invoice PDF request failed:", error);
      toast.error(t("awbModal.invoiceDownloadFailedToast"));
    } finally {
      setInvoiceBusy(false);
    }
  };

  const trackingDescription = hasTrackingNumber
    ? trackingNumber
    : `${t("awbModal.trackingReferenceFallback")}: ${trackingNumber}`;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto p-0" aria-describedby={undefined}>
        <DialogHeader className="sr-only">
          <DialogTitle>{t("awbModal.srTitle", { trackingNumber })}</DialogTitle>
        </DialogHeader>

        <div className="no-print sticky top-0 z-10 flex items-center justify-between bg-card border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            <h2 className="text-base font-bold text-foreground">{t("awbModal.title")}</h2>
          </div>
          <Button
            variant="ghost"
            size="icon"
            onClick={() => onOpenChange(false)}
            className="h-8 w-8"
            aria-label={t("common.close")}
          >
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className={cn("awb-print-area p-6 sm:p-8", printMode === "thermal" && "awb-print-area--thermal")}>
          <div className="awb-header flex items-start justify-between gap-4 mb-6 pb-4 border-b-2 border-primary">
            <div className="flex items-center gap-3 min-w-0">
              <LogoMark size={48} className="awb-brand-mark" />
              <div className="min-w-0">
                <p className="awb-brand-title text-lg font-extrabold text-foreground leading-tight">{t("common.brandName")}</p>
                <p className="awb-brand-meta text-[10px] font-medium tracking-[0.2em] text-muted-foreground">{t("common.brandNameEn")}</p>
                <p className="awb-brand-meta text-[10px] text-muted-foreground mt-1">{t("common.brandSubtitle")}</p>
              </div>
            </div>
            <div className="text-end shrink-0">
              <div className="awb-carrier-box rounded-lg bg-primary/10 px-3 py-1.5 mb-1">
                <p className="text-[10px] text-muted-foreground">{t("awbModal.carrierLabel")}</p>
                <p className="text-sm font-bold text-primary">{carrier}</p>
              </div>
              <span className={cn(
                "inline-block rounded-full px-2.5 py-1 text-[10px] font-bold",
                isCOD ? "bg-amber-100 text-amber-800 dark:bg-amber-500/20 dark:text-amber-200" : "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/20 dark:text-emerald-300"
              )}>
                {paymentValue}
              </span>
            </div>
          </div>

          <div className="awb-barcode-block flex flex-col items-center mb-6 py-4 bg-muted/30 rounded-xl border border-border">
            <BarcodeSvg value={trackingNumber} width={360} height={72} />
            <button
              type="button"
              onClick={handleCopyTracking}
              className="no-print mt-2 inline-flex items-center gap-1.5 text-xs text-muted-foreground hover:text-primary transition-colors"
              aria-label={t("awbModal.copyTrackingAria")}
            >
              {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{trackingDescription}</span>
            </button>
          </div>

          <div className="awb-parties-grid grid grid-cols-2 gap-4 mb-6">
            <div className="awb-party-card rounded-lg border-2 border-emerald-200 bg-emerald-50/40 dark:border-emerald-500/30 dark:bg-emerald-500/10 p-4 min-w-0">
              <p className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 mb-2 tracking-wider">{t("awbModal.senderFrom")}</p>
              <p className="awb-party-name text-sm font-bold text-foreground mb-1 break-words">{shipment.senderName ?? none}</p>
              <p className="text-xs text-muted-foreground" dir="ltr">{shipment.senderPhone ?? none}</p>
              <p className="text-xs text-foreground mt-2 break-words">{shipment.senderCity ?? none}</p>
              <p className="text-[11px] text-muted-foreground break-words">{shipment.senderAddress ?? none}</p>
            </div>
            <div className="awb-party-card rounded-lg border-2 border-blue-200 bg-blue-50/40 dark:border-blue-500/30 dark:bg-blue-500/10 p-4 min-w-0">
              <p className="text-[10px] font-bold text-blue-700 dark:text-blue-300 mb-2 tracking-wider">{t("awbModal.receiverTo")}</p>
              <p className="awb-party-name text-sm font-bold text-foreground mb-1 break-words">{shipment.receiverName ?? none}</p>
              <p className="text-xs text-muted-foreground" dir="ltr">{shipment.receiverPhone ?? none}</p>
              <p className="text-xs text-foreground mt-2 break-words">{shipment.receiverCity ?? none}</p>
              <p className="text-[11px] text-muted-foreground break-words">{shipment.receiverAddress ?? none}</p>
            </div>
          </div>

          <div className="awb-details-grid grid grid-cols-4 gap-2 mb-6 text-center">
            <div className="awb-detail-card rounded-lg border border-border p-2.5 min-w-0">
              <p className="text-[10px] text-muted-foreground">{t("awbModal.weight")}</p>
              <p className="text-sm font-bold text-foreground break-words">{weightLabel}</p>
            </div>
            <div className="awb-detail-card rounded-lg border border-border p-2.5 min-w-0">
              <p className="text-[10px] text-muted-foreground">{t("awbModal.piecesCount")}</p>
              <p className="text-sm font-bold text-foreground">{piecesLabel}</p>
            </div>
            <div className="awb-detail-card rounded-lg border border-border p-2.5 min-w-0">
              <p className="text-[10px] text-muted-foreground">{t("awbModal.serviceType")}</p>
              <p className="text-sm font-bold text-foreground break-words">{service}</p>
            </div>
            <div className="awb-detail-card rounded-lg border border-border p-2.5 min-w-0">
              <p className="text-[10px] text-muted-foreground">{t("awbModal.cost")}</p>
              <p className="text-sm font-bold text-foreground break-words" dir="ltr">{priceLabel}</p>
            </div>
          </div>

          <div className="awb-footer flex items-center justify-between gap-2 pt-4 border-t border-border text-[10px] text-muted-foreground">
            <span>{t("awbModal.issueDate", { date: issueDate })}</span>
            <span>{t("awbModal.footerRights")}</span>
          </div>
        </div>

        <div className="no-print grid grid-cols-2 sm:grid-cols-3 gap-2 p-4 sm:p-5 border-t border-border bg-muted/30">
          <Button onClick={() => handlePrint("thermal")} className="gap-2" disabled={printMode !== null}>
            <Printer className="h-4 w-4" />{t("awbModal.thermal4x6")}
          </Button>
          <Button variant="outline" onClick={() => handlePrint("a4")} className="gap-2" disabled={printMode !== null}>
            <FileText className="h-4 w-4" />{t("awbModal.paperA4")}
          </Button>
          <Button variant="outline" onClick={handleDownloadPdf} className="gap-2" disabled={pdfBusy}>
            {pdfBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Download className="h-4 w-4" />}
            {t("awbModal.downloadWaybillPdf")}
          </Button>
          <Button variant="outline" onClick={handleSharePdf} className="gap-2" disabled={pdfBusy}>
            {pdfBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Share2 className="h-4 w-4" />}
            {t("awbModal.shareWaybillPdf")}
          </Button>
          <Button variant="outline" onClick={handleDownloadInvoice} className="gap-2" disabled={invoiceBusy}>
            {invoiceBusy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Receipt className="h-4 w-4" />}
            {t("awbModal.zatcaInvoice")}
          </Button>
          <Button variant="outline" onClick={handleShareWhatsApp} className="gap-2">
            <Share2 className="h-4 w-4" />{t("awbModal.shareWhatsapp")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
