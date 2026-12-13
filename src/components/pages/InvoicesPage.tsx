"use client";

import { useState, useMemo } from "react";
import {
  FileText,
  Search,
  Eye,
  Download,
  Loader2,
  Calendar,
  Printer,
  X,
  Share2,
  CheckCircle2,
  Hash,
  Truck,
} from "lucide-react";
import { toast } from "sonner";
import { useAuth } from "@/hooks/useAuth";
import { useInvoices } from "@/hooks/useData";
import { invoicesApi, proxifyBackendUrl } from "@/lib/api/services";
import { PageHeader } from "@/components/common/PageHeader";
import {
  LoadingState,
  ErrorState,
  EmptyState,
} from "@/components/common/StateViews";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Card, CardContent } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { LogoMark } from "@/components/brand/Logo";
import { formatDate, formatSAR, halToSar } from "@/lib/format";
import { useTranslation } from "@/i18n";
import type { Invoice } from "@/types/api";

/** Prefer the backend's `issuedAt` timestamp; fall back to createdAt/issueDate. */
function invoiceDate(inv?: Invoice | null): string | undefined {
  if (!inv) return undefined;
  const candidates = [inv.issuedAt, inv.createdAt, inv.issueDate];
  for (const c of candidates) {
    if (typeof c === "string" && c.length > 0) return c;
  }
  return undefined;
}

/** Human-readable invoice number — falls back to a short slice of the id. */
function invoiceNumberLabel(inv: Invoice | null): string {
  return inv?.number ?? inv?.invoiceNumber ?? (inv?.id ?? "").slice(0, 8).toUpperCase();
}

/** Resolve the authenticated PDF URL for a SPECIFIC invoice (used by both the
 *  preview modal and the per-row download buttons). */
async function getPdfUrl(inv: Invoice | null, token: string | null): Promise<string> {
  if (!inv || !token) throw new Error("invoice_auth_required");
  // `proxifyBackendUrl` rewrites backend-relative URLs (e.g.
  // "/api/v1/invoices/123/print?sig=...") to "/api/proxy/api/v1/invoices/..."
  // so they're served through the Next.js proxy and authenticated via the
  // refresh cookie. Absolute https URLs (rare here) pass through untouched.
  const resolve = (candidate: unknown): string | null => {
    if (typeof candidate !== "string") return null;
    return proxifyBackendUrl(candidate);
  };

  const existingUrl = resolve(inv.pdfUrl) ?? resolve(inv.printUrl);
  if (existingUrl) return existingUrl;

  const response = await invoicesApi.pdf(token, inv.id);
  const apiUrl = resolve(response?.url);
  if (!apiUrl) throw new Error("invoice_pdf_unavailable");
  return apiUrl;
}

/** Fetch a PDF URL as a blob and verify the payload really is a PDF. */
async function fetchPdfBlob(url: string): Promise<Blob> {
  const response = await fetch(url, { credentials: "same-origin" });
  if (!response.ok) throw new Error(`invoice_pdf_http_${response.status}`);
  const blob = await response.blob();
  const signature = await blob.slice(0, 5).text();
  if (signature !== "%PDF-") throw new Error("invoice_response_is_not_pdf");
  return new Blob([blob], { type: "application/pdf" });
}

/** Save a PDF blob as a download named after the invoice number. */
function savePdfBlob(blob: Blob, invoiceNumber: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = `Invoice-${invoiceNumber.replace(/[^a-zA-Z0-9_-]+/g, "-")}.pdf`;
  anchor.style.display = "none";
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function InvoicesPage() {
  const { token } = useAuth();
  const { list, loading, error, reload } = useInvoices(token);
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  // NEW: popup invoice preview state (replaces window.open("#") navigation)
  const [selectedInvoice, setSelectedInvoice] = useState<Invoice | null>(null);

  const filtered = useMemo(() => {
    if (!q) return list;
    const lq = q.toLowerCase();
    return list.filter(
      (i) =>
        (i.number ?? i.invoiceNumber ?? "")
          .toLowerCase()
          .includes(lq) ||
        (i.trackingNumber ?? "").toLowerCase().includes(lq)
    );
  }, [list, q]);

  const openInvoice = (inv: Invoice) => {
    setSelectedInvoice(inv);
  };

  // NEW: per-row busy state — shows a spinner on the downloading row's button.
  const [rowBusyId, setRowBusyId] = useState<string | null>(null);

  /** Download an invoice PDF directly from a row button (same flow the preview
   *  modal's download button uses): open a fallback window while the click is
   *  still a user gesture, fetch the blob, and save it. If the blob fetch
   *  fails, navigate the fallback window to the PDF URL instead. */
  const downloadInvoicePdf = async (inv: Invoice) => {
    if (rowBusyId) return;
    setRowBusyId(inv.id);
    const fallbackWindow = window.open("about:blank", "_blank");
    if (fallbackWindow) fallbackWindow.opener = null;
    try {
      const url = await getPdfUrl(inv, token);
      try {
        const blob = await fetchPdfBlob(url);
        savePdfBlob(blob, invoiceNumberLabel(inv));
        fallbackWindow?.close();
        toast.success(t("invoicesPage.invoiceDownloadedToast"));
      } catch {
        if (fallbackWindow) {
          fallbackWindow.location.replace(url);
          toast.info(t("awbModal.invoicePdfLinkFallbackToast"));
        } else {
          toast.error(t("awbModal.popupBlockedToast"));
        }
      }
    } catch (error) {
      fallbackWindow?.close();
      console.error("Invoice PDF download failed:", error);
      toast.error(t("awbModal.invoiceUnavailableToast"));
    } finally {
      setRowBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title={t("invoicesPage.title")}
        description={t("invoicesPage.description")}
      />

      <div className="relative">
        <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
        <Input
          placeholder={t("invoicesPage.searchPlaceholder")}
          className="ps-9"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>

      <Card className="overflow-hidden">
        <CardContent className="p-0">
          {loading ? (
            <LoadingState message={t("invoicesPage.loading")} className="py-16" />
          ) : error ? (
            <ErrorState message={error} onRetry={reload} className="py-16" />
          ) : filtered.length === 0 ? (
            <EmptyState
              title={q ? t("common.noResults") : t("invoicesPage.emptyTitle")}
              description={
                q
                  ? t("common.tryAdjustingSearchOnly")
                  : t("invoicesPage.emptyDesc")
              }
              icon={FileText}
              className="py-16"
            />
          ) : (
            <>
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow className="bg-muted/40 hover:bg-muted/40">
                      <TableHead className="text-start">{t("invoicesPage.table.invoiceNumber")}</TableHead>
                      <TableHead className="text-start">{t("invoicesPage.table.trackingNumber")}</TableHead>
                      <TableHead className="text-start">{t("invoicesPage.table.amount")}</TableHead>
                      <TableHead className="text-start">{t("invoicesPage.table.vat")}</TableHead>
                      <TableHead className="text-start">{t("invoicesPage.table.total")}</TableHead>
                      <TableHead className="text-start">{t("invoicesPage.table.status")}</TableHead>
                      <TableHead className="text-start">{t("invoicesPage.table.date")}</TableHead>
                      <TableHead className="text-start">{t("invoicesPage.table.action")}</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filtered.map((inv) => {
                      const total =
                        typeof inv.totalHal === "number" && Number.isFinite(inv.totalHal)
                          ? halToSar(inv.totalHal)
                          : inv.total ?? 0;
                      const amount =
                        typeof inv.amountHal === "number" && Number.isFinite(inv.amountHal)
                          ? halToSar(inv.amountHal)
                          : typeof inv.subtotalHal === "number" && Number.isFinite(inv.subtotalHal)
                            ? halToSar(inv.subtotalHal)
                            : inv.amount ?? inv.subtotal ?? 0;
                      const vat =
                        typeof inv.vatHal === "number" && Number.isFinite(inv.vatHal)
                          ? halToSar(inv.vatHal)
                          : inv.vat ?? 0;
                      return (
                        <TableRow key={inv.id} className="hover:bg-muted/30">
                          <TableCell className="font-mono text-xs font-semibold text-primary">
                            {inv.number ?? inv.invoiceNumber ?? inv.id.slice(0, 8).toUpperCase()}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {inv.trackingNumber ?? t("common.none")}
                          </TableCell>
                          <TableCell className="text-sm" dir="ltr">
                            {Number.isFinite(amount) ? formatSAR(amount, { unit: "sar" }) : t("common.none")}
                          </TableCell>
                          <TableCell
                            className="text-sm text-muted-foreground"
                            dir="ltr"
                          >
                            {Number.isFinite(vat) ? formatSAR(vat, { unit: "sar" }) : t("common.none")}
                          </TableCell>
                          <TableCell className="text-sm font-bold" dir="ltr">
                            {Number.isFinite(total) ? formatSAR(total, { unit: "sar" }) : t("common.none")}
                          </TableCell>
                          <TableCell>
                            <Badge variant="outline" className="bg-muted/30">
                              {inv.status ?? t("common.none")}
                            </Badge>
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">
                            {formatDate(invoiceDate(inv))}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-1">
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => openInvoice(inv)}
                                aria-label={`${t("invoicesPage.viewInvoiceBtn")} ${inv.number ?? inv.invoiceNumber ?? inv.id.slice(0, 8)}`}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-7 w-7"
                                onClick={() => void downloadInvoicePdf(inv)}
                                aria-label={`${t("invoicesPage.downloadInvoiceAria")} ${inv.number ?? inv.invoiceNumber ?? inv.id.slice(0, 8)}`}
                                disabled={rowBusyId === inv.id}
                              >
                                {rowBusyId === inv.id ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <Download className="h-3.5 w-3.5" />
                                )}
                              </Button>
                            </div>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>

              <div className="md:hidden divide-y divide-border">
                {filtered.map((inv) => {
                  const total =
                    typeof inv.totalHal === "number" && Number.isFinite(inv.totalHal)
                      ? halToSar(inv.totalHal)
                      : inv.total ?? 0;
                  return (
                    <div key={inv.id} className="p-4 space-y-2">
                      <div className="flex items-center justify-between">
                        <span className="font-mono text-xs font-semibold text-primary">
                          {inv.number ?? inv.invoiceNumber ?? inv.id.slice(0, 8).toUpperCase()}
                        </span>
                        <Badge variant="outline">{inv.status ?? t("common.none")}</Badge>
                      </div>
                      {inv.trackingNumber && (
                        <p className="text-xs text-muted-foreground" dir="ltr">
                          {inv.trackingNumber}
                        </p>
                      )}
                      <div className="flex items-center justify-between text-sm">
                        <span className="text-muted-foreground">{t("invoicesPage.table.total")}</span>
                        <span className="font-bold" dir="ltr">
                          {Number.isFinite(total) ? formatSAR(total, { unit: "sar" }) : t("common.none")}
                        </span>
                      </div>
                      <div className="flex items-center justify-between gap-2 text-[11px] text-muted-foreground">
                        <span className="flex items-center gap-1">
                          <Calendar className="h-3 w-3" />
                          {formatDate(invoiceDate(inv))}
                        </span>
                        <span className="flex items-center gap-1.5">
                          <Button
                            variant="outline"
                            size="icon"
                            onClick={() => openInvoice(inv)}
                            className="h-7 w-7"
                            aria-label={`${t("invoicesPage.viewInvoiceBtn")} ${inv.number ?? inv.invoiceNumber ?? inv.id.slice(0, 8)}`}
                          >
                            <Eye className="h-3 w-3" />
                          </Button>
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => void downloadInvoicePdf(inv)}
                            className="h-7 gap-1 text-xs"
                            disabled={rowBusyId === inv.id}
                          >
                            {rowBusyId === inv.id ? (
                              <Loader2 className="h-3 w-3 animate-spin" />
                            ) : (
                              <Download className="h-3 w-3" />
                            )}
                            {t("invoicesPage.downloadInvoiceBtn")}
                          </Button>
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </>
          )}
        </CardContent>
      </Card>

      {/* NEW: Invoice preview popup — replaces the broken window.open("#") flow */}
      <InvoicePreviewModal
        invoice={selectedInvoice}
        onClose={() => setSelectedInvoice(null)}
        onDownload={downloadInvoicePdf}
      />
    </div>
  );
}

/* ============================================================================
 * InvoicePreviewModal — displays the invoice fields received from the API.
 * PDF download/share use the existing invoice PDF endpoint; this preview does
 * not fabricate tax identifiers, QR seals, or ZATCA compliance claims.
 * ==========================================================================*/
function InvoicePreviewModal({
  invoice,
  onClose,
  onDownload,
}: {
  invoice: Invoice | null;
  onClose: () => void;
  /** Runs the shared invoice PDF download flow (owned by the page, so the
   *  preview modal and the table rows use ONE implementation). */
  onDownload: (inv: Invoice) => void | Promise<void>;
}) {
  const { token } = useAuth();
  const { t, locale, dir } = useTranslation();
  const [fileBusy, setFileBusy] = useState(false);

  const total =
    typeof invoice?.totalHal === "number"
      ? halToSar(invoice.totalHal)
      : invoice?.total ?? 0;
  const amount =
    typeof invoice?.amountHal === "number" && Number.isFinite(invoice.amountHal)
      ? halToSar(invoice.amountHal)
      : typeof invoice?.subtotalHal === "number" && Number.isFinite(invoice.subtotalHal)
        ? halToSar(invoice.subtotalHal)
        : invoice?.amount ?? invoice?.subtotal ?? 0;
  const vat =
    typeof invoice?.vatHal === "number" && Number.isFinite(invoice.vatHal)
      ? halToSar(invoice.vatHal)
      : invoice?.vat ?? 0;
  const invoiceNumber = invoiceNumberLabel(invoice);
  const status = invoice?.status ?? t("common.none");
  const isPaid = (invoice?.status ?? "").toUpperCase() === "PAID" || invoice?.status === "مدفوعة";

  const escapeHtml = (value: string) => {
    const entities: Record<string, string> = {
      "&": "&amp;",
      "<": "&lt;",
      ">": "&gt;",
      '"': "&quot;",
      "'": "&#39;",
    };
    return value.replace(/[&<>"']/g, (character) => entities[character] ?? character);
  };

  const buildInvoiceHtml = (): string => {
    const safeInvoiceNumber = escapeHtml(invoiceNumber);
    const safeTrackingNumber = escapeHtml(invoice?.trackingNumber ?? t("common.none"));
    const safeStatus = escapeHtml(status);
    const rows = [
      [t("invoicesPage.subtotalBeforeVat"), amount.toFixed(2)],
      [t("invoicesPage.vat15Percent"), vat.toFixed(2)],
      [t("invoicesPage.totalWithVat"), total.toFixed(2)],
    ];
    return `<!DOCTYPE html>
<html lang="${locale}" dir="${dir}">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>${escapeHtml(t("invoicesPage.previewDialogTitle"))} — ${safeInvoiceNumber}</title>
<style>
  * { box-sizing:border-box; }
  body { font-family: "Segoe UI", Tahoma, sans-serif; background:#f6f6f4; margin:0; padding:32px; color:#0f172a; }
  .invoice { max-width:680px; margin:0 auto; background:#fff; border-radius:14px; box-shadow:0 6px 30px rgba(0,0,0,.08); overflow:hidden; }
  @page { size: A4; margin: 12mm; }
  .head { background:linear-gradient(135deg,#0D3B3E,#1F7A4E); color:#fff; padding:28px 32px; display:flex; justify-content:space-between; align-items:center; gap:16px; }
  .brand-name { font-size:22px; font-weight:800; margin:0; }
  .brand-sub { font-size:11px; letter-spacing:.2em; opacity:.85; margin:2px 0 0; }
  .invoice-badge { background:rgba(255,255,255,.15); border:1px solid rgba(255,255,255,.25); padding:8px 14px; border-radius:8px; font-size:11px; font-weight:700; }
  .body { padding:28px 32px; }
  .meta { display:grid; grid-template-columns:1fr 1fr; gap:14px 24px; margin-bottom:22px; }
  .meta-item { font-size:13px; min-width:0; }
  .meta-label { color:#64748b; font-size:11px; margin-bottom:2px; }
  .meta-value { font-weight:600; overflow-wrap:anywhere; }
  .meta-value.mono { font-family:monospace; direction:ltr; }
  table { width:100%; border-collapse:collapse; margin:12px 0 22px; }
  th, td { padding:12px 14px; border-bottom:1px solid #e2e8f0; font-size:13px; }
  th { background:#f1f5f9; color:#475569; font-weight:700; font-size:12px; }
  .total-row td { font-weight:800; font-size:15px; background:#f0fdf4; border-bottom:none; }
  .foot { padding:16px 32px; border-top:1px solid #e2e8f0; font-size:11px; color:#94a3b8; text-align:center; }
  .status { display:inline-block; padding:4px 12px; border-radius:999px; background:#f1f5f9; color:#334155; font-size:11px; font-weight:700; }
  .status.paid { background:#dcfce7; color:#166534; }
  @media print { body { background:#fff; padding:0; } .invoice { box-shadow:none; max-width:100%; } }
  @media(max-width:520px) { body { padding:8px; } .head,.body { padding:18px; } .meta { gap:10px; } }
</style>
</head>
<body>
<div class="invoice">
  <div class="head">
    <div>
      <p class="brand-name">${escapeHtml(t("common.brandName"))}</p>
      <p class="brand-sub">${escapeHtml(t("common.brandNameEn"))} — ${escapeHtml(t("common.brandSubtitle"))}</p>
    </div>
    <span class="invoice-badge">${escapeHtml(t("invoicesPage.electronicInvoiceBadge"))}</span>
  </div>
  <div class="body">
    <div class="meta">
      <div class="meta-item"><div class="meta-label">${escapeHtml(t("invoicesPage.table.invoiceNumber"))}</div><div class="meta-value mono">${safeInvoiceNumber}</div></div>
      <div class="meta-item"><div class="meta-label">${escapeHtml(t("invoicesPage.invoiceStatusLabel"))}</div><div class="meta-value"><span class="status ${isPaid ? "paid" : ""}">${safeStatus}</span></div></div>
      <div class="meta-item"><div class="meta-label">${escapeHtml(t("invoicesPage.shipmentTrackingLabel"))}</div><div class="meta-value mono">${safeTrackingNumber}</div></div>
      <div class="meta-item"><div class="meta-label">${escapeHtml(t("invoicesPage.issueDateTimeLabel"))}</div><div class="meta-value">${escapeHtml(formatDate(invoiceDate(invoice)))}</div></div>
    </div>
    <table>
      <thead><tr><th>${escapeHtml(t("invoicesPage.itemHeader"))}</th><th style="text-align:end">${escapeHtml(t("invoicesPage.amountSarHeader"))}</th></tr></thead>
      <tbody>
        ${rows.map(([label, val], index) => `<tr class="${index === rows.length - 1 ? "total-row" : ""}"><td>${escapeHtml(label)}</td><td style="text-align:end;direction:ltr">${val}</td></tr>`).join("")}
      </tbody>
    </table>
  </div>
  <div class="foot">${escapeHtml(t("invoicesPage.invoiceHtmlFooter", { year: new Date().getFullYear() }))}</div>
</div>
</body>
</html>`;
  };

  const handleDownload = async () => {
    if (!invoice) return;
    setFileBusy(true);
    try {
      // Delegates to the page-owned flow so the preview modal and the table
      // row buttons share ONE download implementation (fallback window, blob
      // fetch, save, and all toasts live in the page's downloadInvoicePdf).
      await onDownload(invoice);
    } finally {
      setFileBusy(false);
    }
  };

  const handleShare = async () => {
    if (!invoice) return;
    setFileBusy(true);
    try {
      const url = await getPdfUrl(invoice, token);
      const text = `${t("invoicesPage.previewDialogTitle")}: ${invoiceNumber}\n${t("invoicesPage.shipmentTrackingLabel")}: ${invoice.trackingNumber ?? t("common.none")}`;
      let blob: Blob;
      try {
        blob = await fetchPdfBlob(url);
      } catch {
        const opened = window.open(url, "_blank", "noopener,noreferrer");
        window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
        toast.info(opened ? t("awbModal.invoicePdfLinkFallbackToast") : t("awbModal.popupBlockedToast"));
        return;
      }

      if (typeof File === "function" && typeof navigator.share === "function" && typeof navigator.canShare === "function") {
        const file = new File([blob], `Invoice-${invoiceNumber}.pdf`, { type: "application/pdf" });
        if (navigator.canShare({ files: [file] })) {
          try {
            await navigator.share({ files: [file], title: t("invoicesPage.previewDialogTitle"), text });
            toast.success(t("awbModal.pdfSharedToast"));
            return;
          } catch (shareError) {
            if (shareError instanceof Error && shareError.name === "AbortError") return;
            // User activation may expire while a remote PDF is being fetched.
            // Keep the PDF available locally and offer the WhatsApp text fallback.
          }
        }
      }
      savePdfBlob(blob, invoiceNumber);
      window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, "_blank", "noopener,noreferrer");
      toast.info(t("awbModal.pdfShareFallbackToast"));
    } catch (error) {
      if (error instanceof Error && error.name === "AbortError") return;
      console.error("Invoice PDF sharing failed:", error);
      toast.error(t("awbModal.pdfShareFailedToast"));
    } finally {
      setFileBusy(false);
    }
  };

  const handlePrint = () => {
    if (!invoice) return;
    const printWindow = window.open("about:blank", "_blank", "width=820,height=900");
    if (!printWindow) {
      toast.error(t("invoicesPage.popupBlockedError"));
      return;
    }
    printWindow.opener = null;
    try {
      printWindow.document.open();
      printWindow.document.write(buildInvoiceHtml());
      printWindow.document.close();
      window.setTimeout(() => {
        if (!printWindow.closed) {
          printWindow.focus();
          printWindow.print();
        }
      }, 250);
    } catch (error) {
      printWindow.close();
      console.error("Invoice print preparation failed:", error);
      toast.error(t("invoicesPage.popupBlockedError"));
    }
  };

  if (!invoice) return null;

  return (
    <Dialog open={!!invoice} onOpenChange={(isOpen) => !isOpen && onClose()}>
      <DialogContent className="max-w-2xl max-h-[92vh] overflow-y-auto p-0" aria-describedby={undefined}>
        <DialogHeader className="sr-only">
          <DialogTitle>{t("invoicesPage.previewDialogSrTitle", { number: invoiceNumber })}</DialogTitle>
        </DialogHeader>

        <div className="sticky top-0 z-10 flex items-center justify-between bg-card border-b border-border px-5 py-3">
          <div className="flex items-center gap-2">
            <FileText className="h-5 w-5 text-primary" />
            <h2 className="text-base font-bold text-foreground">{t("invoicesPage.previewDialogTitle")}</h2>
          </div>
          <Button variant="ghost" size="icon" onClick={onClose} className="h-8 w-8" aria-label={t("common.close")}>
            <X className="h-4 w-4" />
          </Button>
        </div>

        <div className="invoice-print-area p-6 sm:p-8">
          <div className="flex items-start justify-between gap-4 mb-6 pb-4 border-b-2 border-primary">
            <div className="flex items-center gap-3">
              <LogoMark size={48} />
              <div>
                <p className="text-lg font-extrabold text-foreground leading-tight">{t("common.brandName")}</p>
                <p className="text-[10px] font-medium tracking-[0.2em] text-muted-foreground">{t("common.brandNameEn")}</p>
              </div>
            </div>
            <div className="text-end space-y-2">
              <span className="inline-flex items-center rounded-lg bg-muted border border-border px-2.5 py-1.5 text-[11px] font-bold text-foreground">
                {t("invoicesPage.electronicInvoiceBadge")}
              </span>
              <div>
                <span className={`inline-flex items-center gap-1 rounded-full px-2 py-1 text-[10px] font-bold ${isPaid ? "bg-emerald-100 text-emerald-800" : "bg-muted text-muted-foreground"}`}>
                  <CheckCircle2 className="h-3 w-3" />
                  {isPaid ? t("invoicesPage.paidBadge") : status}
                </span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4 mb-6">
            <MetaRow icon={<Hash className="h-3.5 w-3.5" />} label={t("invoicesPage.table.invoiceNumber")} value={invoiceNumber} mono />
            <MetaRow icon={<Truck className="h-3.5 w-3.5" />} label={t("invoicesPage.shipmentTrackingLabel")} value={invoice.trackingNumber ?? t("common.none")} mono />
            <MetaRow icon={<Calendar className="h-3.5 w-3.5" />} label={t("invoicesPage.issueDateTimeLabel")} value={formatDate(invoiceDate(invoice))} />
          </div>

          <div className="rounded-xl border border-border overflow-hidden mb-6">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-muted/40 text-muted-foreground text-xs">
                  <th className="text-start p-3 font-semibold">{t("invoicesPage.itemHeader")}</th>
                  <th className="text-end p-3 font-semibold">{t("invoicesPage.amountSarHeader")}</th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t border-border">
                  <td className="p-3 text-foreground">{t("invoicesPage.subtotalBeforeVat")}</td>
                  <td className="p-3 text-end font-medium" dir="ltr">{amount.toFixed(2)}</td>
                </tr>
                <tr className="border-t border-border">
                  <td className="p-3 text-foreground">{t("invoicesPage.vat15Percent")}</td>
                  <td className="p-3 text-end font-medium text-muted-foreground" dir="ltr">{vat.toFixed(2)}</td>
                </tr>
                <tr className="border-t border-border bg-emerald-50/60">
                  <td className="p-3 font-bold text-foreground">{t("invoicesPage.totalWithVat")}</td>
                  <td className="p-3 text-end font-extrabold text-emerald-700 text-base" dir="ltr">{total.toFixed(2)}</td>
                </tr>
              </tbody>
            </table>
          </div>
        </div>

        <div className="sticky bottom-0 grid grid-cols-2 sm:grid-cols-4 gap-2 p-4 border-t border-border bg-card">
          <Button onClick={handleDownload} className="gap-2" disabled={fileBusy}>
            {fileBusy ? <Download className="h-4 w-4 animate-pulse" /> : <Download className="h-4 w-4" />}
            {t("invoicesPage.downloadInvoiceBtn")}
          </Button>
          <Button variant="outline" onClick={handleShare} className="gap-2" disabled={fileBusy}>
            <Share2 className="h-4 w-4" />{t("invoicesPage.shareInvoiceBtn")}
          </Button>
          <Button variant="outline" onClick={handlePrint} className="gap-2">
            <Printer className="h-4 w-4" />{t("invoicesPage.printInvoiceBtn")}
          </Button>
          <Button variant="ghost" onClick={onClose} className="gap-2">
            <X className="h-4 w-4" />{t("common.close")}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function MetaRow({
  icon,
  label,
  value,
  mono,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="space-y-1">
      <p className="text-[11px] text-muted-foreground flex items-center gap-1.5">
        {icon}
        {label}
      </p>
      <p
        className={`text-sm font-semibold text-foreground ${
          mono ? "font-mono" : ""
        }`}
        dir={mono ? "ltr" : undefined}
      >
        {value}
      </p>
    </div>
  );
}
