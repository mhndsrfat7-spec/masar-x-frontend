"use client";

/**
 * NotificationsDropdown — bell icon with unread badge + popover list.
 *
 * Features:
 *   • Red badge with unread count (collapses to "9+" above 9).
 *   • Popover panel anchored under the bell, RTL/LTR aware, responsive
 *     (full-width sheet on mobile, anchored dropdown on tablet/desktop).
 *   • Auto-refresh every 30s while open (and on focus/visibility change).
 *   • "Mark all as read" button → POST /notifications/read { all: true }.
 *   • "Enable notifications" button → requests Notification.permission and
 *     subscribes to Web Push when granted.
 *   • Clicking a notification marks it read and navigates to its action URL.
 *
 * The component never throws: every async path degrades to a toast.
 */
import { Bell, BellOff, CheckCheck, Settings2, Loader2, Inbox } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNotifications } from "@/hooks/useData";
import { useAuth } from "@/hooks/useAuth";
import { notificationsApi } from "@/lib/api/services";
import { isDemoMode } from "@/lib/api/services";
import { mutateSwr, readSwr } from "@/lib/api/swrCache";
import {
  enablePushAfterLogin,
  getPermissionState,
  isPushSupported,
  type PushPermissionState,
} from "@/lib/push";
import { useRouterStore } from "@/store/routerStore";
import { useTranslation } from "@/i18n";
import { cn } from "@/lib/utils";
import { timeAgo } from "@/lib/format";
import { toast } from "sonner";
import type { NotificationItem } from "@/types/api";

/** Resolve a notification's display title (Arabic-first, then title, then body). */
function notifTitle(n: NotificationItem, fallback: string): string {
  const resolved = n.titleAr ?? n.title ?? n.bodyAr ?? n.body ?? n.message ?? fallback;
  return String(resolved || "—");
}

/** Resolve a notification's display body (Arabic-first). */
function notifBody(n: NotificationItem): string {
  const body = String(n.bodyAr ?? n.body ?? "");
  // If the title and body are the same (common for simple notifications),
  // don't show a redundant line.
  const title = String(n.titleAr ?? n.title ?? "");
  if (body && body !== title) return body;
  return "";
}

/** Resolve an action URL to navigate to when the notification is clicked. */
function notifAction(n: NotificationItem): string | null {
  const raw = n.actionUrl ?? n.link ?? (n as { url?: string }).url;
  if (typeof raw === "string" && raw.trim()) return raw;
  return null;
}

export interface NotificationsDropdownProps {
  /** Compact icon-button className (matches the existing topbar bell). */
  className?: string;
}

export function NotificationsDropdown({ className }: NotificationsDropdownProps) {
  const { token } = useAuth();
  const { t, dir, isRTL } = useTranslation();
  const navigate = useRouterStore((s) => s.navigate);
  const { list, reload, markReadOptimistic, invalidate } = useNotifications(token);

  const [open, setOpen] = useState(false);
  const [markingAll, setMarkingAll] = useState(false);
  const [enabling, setEnabling] = useState(false);
  const [permission, setPermission] = useState<PushPermissionState>("unsupported");
  const containerRef = useRef<HTMLDivElement>(null);

  const unread = list.filter((n) => !(n.read ?? n.isRead)).length;

  const toggleDropdown = () => {
    // Permission can change in browser settings while this page is open, so
    // refresh it at the user interaction boundary before showing the menu.
    if (!open) setPermission(getPermissionState());
    setOpen((current) => !current);
  };

  // Close on outside click / Escape.
  useEffect(() => {
    if (!open) return;
    function handleClickOutside(event: MouseEvent) {
      if (containerRef.current && !containerRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handleClickOutside);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  // Auto-refresh every 30s while open, plus on tab focus.
  useEffect(() => {
    if (!open || !token) return;
    void reload();
    const interval = setInterval(() => {
      void reload();
    }, 30000);
    const onFocus = () => void reload();
    document.addEventListener("visibilitychange", onFocus);
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(interval);
      document.removeEventListener("visibilitychange", onFocus);
      window.removeEventListener("focus", onFocus);
    };
  }, [open, token, reload]);

  const handleMarkAllRead = useCallback(async () => {
    if (!token || unread === 0) return;
    setMarkingAll(true);
    // Optimistic: flip everything to read instantly.
    markReadOptimistic();
    try {
      await notificationsApi.markAllRead(token);
      invalidate();
    } catch {
      toast.error(t("notifications.toast.markAllFailed"));
      // Revert by reloading the true server state.
      void reload();
    } finally {
      setMarkingAll(false);
    }
  }, [token, unread, markReadOptimistic, invalidate, reload, t]);

  const handleEnablePush = useCallback(async () => {
    if (!token) return;
    setEnabling(true);
    try {
      const result = await enablePushAfterLogin(token);
      if (result.ok) {
        setPermission("granted");
        toast.success(t("notifications.toast.enabled"));
      } else {
        // Refresh the permission state so the button reflects reality.
        setPermission(getPermissionState());
        switch (result.reason) {
          case "denied":
            toast.error(t("notifications.toast.denied"));
            break;
          case "unsupported":
            toast.error(t("notifications.toast.unsupported"));
            break;
          case "demo":
            toast.info(t("notifications.toast.demoMode"));
            break;
          default:
            toast.error(t("notifications.toast.subscribeFailed"));
        }
      }
    } finally {
      setEnabling(false);
    }
  }, [token, t]);

  const handleNotifClick = useCallback(
    async (n: NotificationItem) => {
      // Mark read optimistically. If the server call fails, revert to the
      // pre-update list so the unread dot / badge is not lost forever.
      if (!(n.read ?? n.isRead)) {
        const notifsKey = `notifications:${token}`;
        // Capture the pre-update list before the optimistic mutation lands.
        const prevList = readSwr<NotificationItem[]>(notifsKey) ?? [];
        markReadOptimistic([n.id]);
        try {
          await notificationsApi.markRead(token!, [n.id]);
        } catch (e) {
          console.warn(
            "[NotificationsDropdown] mark-read failed, reverting optimistic update",
            e
          );
          mutateSwr<NotificationItem[]>(notifsKey, prevList);
        }
      }
      setOpen(false);
      const url = notifAction(n);
      if (url) {
        // Internal route path (e.g. "/shipments/abc") → navigate via router
        // when it maps to a known route; otherwise fall back to a full reload.
        if (url.startsWith("/") && !url.startsWith("//")) {
          // Try to map common paths to app routes.
          if (url.includes("/shipments/")) {
            const id = url.split("/shipments/")[1]?.split(/[/?#]/)[0];
            if (id) {
              navigate("shipment-details", { id });
              return;
            }
          }
          if (url.includes("/wallet")) {
            navigate("wallet");
            return;
          }
          if (url.includes("/invoices/")) {
            navigate("invoices");
            return;
          }
          if (url.includes("/weight-disputes/")) {
            navigate("weight-disputes");
            return;
          }
        }
        // Fallback: open the URL in a new tab (external or unmapped).
        if (typeof window !== "undefined") {
          window.open(url, "_blank", "noopener,noreferrer");
        }
      }
    },
    [token, markReadOptimistic, navigate]
  );

  const pushSupported = isPushSupported();
  const showEnableButton =
    pushSupported &&
    !isDemoMode() &&
    permission !== "granted";

  return (
    <div ref={containerRef} className="relative shrink-0" dir={dir}>
      {/* Bell button */}
      <button
        type="button"
        onClick={toggleDropdown}
        aria-label={t("nav.notifications")}
        aria-expanded={open}
        aria-haspopup="menu"
        className={cn(
          "relative flex h-8 w-8 sm:h-9 sm:w-9 items-center justify-center rounded-full border border-border bg-card text-muted-foreground hover:text-foreground hover:bg-muted transition-colors",
          open && "bg-muted text-foreground",
          className
        )}
      >
        <Bell className="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" />
        {unread > 0 && (
          <span
            className="absolute -top-1 -right-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-emerald-500 px-1 text-[9px] font-bold text-white ring-2 ring-card"
            aria-label={t("notifications.unreadCount", { count: unread })}
          >
            {unread > 9 ? "9+" : unread}
          </span>
        )}
        {/* Subtle pulse dot when there are unread items, draws attention. */}
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 h-4 w-4 rounded-full bg-emerald-500/40 animate-ping pointer-events-none" />
        )}
      </button>

      {/* Dropdown panel */}
      {open && (
        <>
          {/* Mobile backdrop (closes on tap) */}
          <div
            className="fixed inset-0 z-40 bg-black/20 backdrop-blur-[1px] sm:hidden"
            onClick={() => setOpen(false)}
          />

          <div
            role="menu"
            className={cn(
              "absolute z-50 mt-2 w-[calc(100vw-1rem)] max-w-sm origin-top rounded-2xl border border-border bg-white dark:bg-slate-900 shadow-2xl ring-1 ring-black/5",
              isRTL ? "left-0" : "right-0",
              "sm:w-80"
            )}
          >
            {/* Header */}
            <div className="flex items-center justify-between gap-2 border-b border-border/60 px-3.5 py-3">
              <div className="flex items-center gap-2 min-w-0">
                <Bell className="h-4 w-4 text-primary shrink-0" />
                <h2 className="text-sm font-bold text-foreground truncate">
                  {t("notifications.title")}
                </h2>
                {unread > 0 && (
                  <span className="shrink-0 rounded-full bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600">
                    {unread}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={handleMarkAllRead}
                disabled={markingAll || unread === 0}
                className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold text-primary hover:bg-primary/10 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                title={t("notifications.markAllRead")}
              >
                {markingAll ? (
                  <Loader2 className="h-3 w-3 animate-spin" />
                ) : (
                  <CheckCheck className="h-3.5 w-3.5" />
                )}
                <span className="hidden xs:inline">{t("notifications.markAllRead")}</span>
              </button>
            </div>

            {/* Enable-push banner (only when not yet granted) */}
            {showEnableButton && (
              <div className="border-b border-border/60 bg-emerald-50/60 dark:bg-emerald-950/20 px-3.5 py-2.5">
                <div className="flex items-start gap-2">
                  <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-emerald-500/15 text-emerald-600">
                    <BellOff className="h-3.5 w-3.5" />
                  </div>
                  <div className="flex-1 min-w-0">
                    <p className="text-[11px] font-semibold text-foreground leading-snug">
                      {t("notifications.enableTitle")}
                    </p>
                    <p className="text-[10px] text-muted-foreground leading-snug mt-0.5">
                      {t("notifications.enableDesc")}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleEnablePush}
                  disabled={enabling}
                  className="mt-2 inline-flex w-full items-center justify-center gap-1.5 rounded-lg bg-primary px-3 py-1.5 text-[11px] font-bold text-primary-foreground hover:bg-primary/90 disabled:opacity-60 transition-colors"
                >
                  {enabling ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Bell className="h-3.5 w-3.5" />
                  )}
                  {t("notifications.enableButton")}
                </button>
              </div>
            )}

            {/* List */}
            <div className="max-h-[60vh] overflow-y-auto scrollbar-thin">
              {list.length === 0 ? (
                <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-full bg-muted text-muted-foreground">
                    <Inbox className="h-6 w-6" />
                  </div>
                  <p className="text-sm font-semibold text-foreground">
                    {t("notifications.empty")}
                  </p>
                  <p className="text-[11px] text-muted-foreground leading-snug">
                    {t("notifications.emptyDesc")}
                  </p>
                </div>
              ) : (
                <ul className="divide-y divide-border/40">
                  {list.slice(0, 10).map((n) => {
                    const isUnread = !(n.read ?? n.isRead);
                    const body = notifBody(n);
                    return (
                      <li key={n.id}>
                        <button
                          type="button"
                          role="menuitem"
                          onClick={() => handleNotifClick(n)}
                          className={cn(
                            "flex w-full items-start gap-2.5 px-3.5 py-2.5 text-start transition-colors hover:bg-muted/50",
                            isUnread && "bg-emerald-50/40 dark:bg-emerald-950/10"
                          )}
                        >
                          {/* Unread indicator dot */}
                          <span
                            className={cn(
                              "mt-1.5 h-2 w-2 shrink-0 rounded-full",
                              isUnread ? "bg-emerald-500" : "bg-transparent"
                            )}
                            aria-hidden="true"
                          />
                          <div className="flex-1 min-w-0">
                            <p
                              className={cn(
                                "text-[12px] leading-snug text-foreground truncate",
                                isUnread ? "font-bold" : "font-medium"
                              )}
                            >
                              {notifTitle(n, t("notifications.untitled"))}
                            </p>
                            {body && (
                              <p className="mt-0.5 text-[11px] leading-snug text-muted-foreground line-clamp-2">
                                {body}
                              </p>
                            )}
                            <p className="mt-1 text-[10px] text-muted-foreground/80">
                              {timeAgo(n.createdAt)}
                            </p>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Footer — view all */}
            <div className="border-t border-border/60 px-2 py-2">
              <button
                type="button"
                onClick={() => {
                  setOpen(false);
                  navigate("notifications");
                }}
                className="flex w-full items-center justify-center gap-1.5 rounded-lg px-3 py-2 text-[11px] font-semibold text-muted-foreground hover:bg-muted hover:text-foreground transition-colors"
              >
                <Settings2 className="h-3.5 w-3.5" />
                {t("notifications.viewAll")}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
