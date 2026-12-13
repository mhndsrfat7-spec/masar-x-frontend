/**
 * Web Push subscription logic for Masar X.
 *
 * Flow:
 *   1. requestNotificationPermission()  → asks the browser for permission.
 *   2. subscribeToPush(token)           → fetches VAPID key, subscribes via
 *                                         PushManager, and POSTs the subscription
 *                                         to /notifications/push-subscribe.
 *   3. unsubscribeFromPush(token)       → removes the subscription locally and
 *                                         on the backend.
 *
 * All functions are SSR-safe (they no-op when `window` is undefined) and never
 * throw — they return a typed result so the caller can surface a toast without
 * a try/catch wrapper.
 */
import { notificationsApi } from "@/lib/api/services";
import { isDemoMode } from "@/lib/api/services";

/** Result of a push subscription attempt. */
export type PushSubscriptionResult =
  | { ok: true; subscriptionId?: string }
  | { ok: false; reason: "denied" | "unsupported" | "no_sw" | "no_key" | "subscribe_failed" | "send_failed" | "demo" };

/** Browser permission state (mirrors NotificationPermission). */
export type PushPermissionState = "granted" | "denied" | "default" | "unsupported";

/** Whether the current environment can use Web Push at all. */
export function isPushSupported(): boolean {
  if (typeof window === "undefined") return false;
  return (
    "serviceWorker" in navigator &&
    "PushManager" in window &&
    "Notification" in window &&
    typeof window.Notification !== "undefined"
  );
}

/** Current browser permission, or "unsupported" when Notification API is absent. */
export function getPermissionState(): PushPermissionState {
  if (typeof window === "undefined" || !("Notification" in window)) {
    return "unsupported";
  }
  return window.Notification.permission as PushPermissionState;
}

/**
 * Ask the browser for notification permission. Resolves to the new state.
 * Returns "unsupported" instantly when the API is missing, and "denied" when
 * the user previously blocked notifications (the browser won't re-prompt).
 */
export async function requestNotificationPermission(): Promise<PushPermissionState> {
  if (!isPushSupported()) return "unsupported";
  // If already granted/denied the browser returns the current value without
  // showing the prompt — safe to call unconditionally.
  try {
    const permission = await window.Notification.requestPermission();
    return permission as PushPermissionState;
  } catch {
    return "denied";
  }
}

/**
 * Convert a base64url VAPID public key to a Uint8Array suitable for
 * PushManager.subscribe({ applicationServerKey }). The backend returns the key
 * in base64url encoding (RFC 4648 §5); we restore the standard base64 alphabet
 * before atob.
 */
function urlBase64ToUint8Array(base64url: string): Uint8Array {
  const base64 = base64url.replace(/-/g, "+").replace(/_/g, "/");
  const padding = "=".repeat((4 - (base64.length % 4)) % 4);
  const raw = atob(base64 + padding);
  // Allocate a fresh ArrayBuffer (not SharedArrayBuffer) so the result is
  // assignable to PushSubscriptionOptionsInit.applicationServerKey under
  // strict lib.dom typings.
  const buffer = new ArrayBuffer(raw.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < raw.length; i++) {
    bytes[i] = raw.charCodeAt(i);
  }
  return bytes;
}

/** Detect a sensible platform label from the user agent / display mode. */
function detectPlatform(): "WEB_PWA" | "ANDROID_STORE" | "IOS_STORE" | "DESKTOP" {
  if (typeof navigator === "undefined") return "DESKTOP";
  const ua = navigator.userAgent || "";
  // PWA detection: standalone display mode or iOS standalone.
  const standalone =
    (window.matchMedia?.("(display-mode: standalone)")?.matches ?? false) ||
    // iOS Safari standalone flag
    (window.navigator as unknown as { standalone?: boolean }).standalone === true;
  if (/android/i.test(ua)) {
    return standalone ? "ANDROID_STORE" : "WEB_PWA";
  }
  if (/iphone|ipad|ipod/i.test(ua)) {
    return standalone ? "IOS_STORE" : "WEB_PWA";
  }
  return standalone ? "WEB_PWA" : "DESKTOP";
}

/**
 * Subscribe the current browser to Web Push and register the subscription with
 * the backend. Safe to call multiple times — if a subscription already exists
 * it is reused (PushManager will not create a duplicate).
 *
 * Returns `{ ok: true }` on success, or a typed failure reason otherwise.
 */
export async function subscribeToPush(
  token: string
): Promise<PushSubscriptionResult> {
  if (isDemoMode()) {
    return { ok: false, reason: "demo" };
  }
  if (!isPushSupported()) {
    return { ok: false, reason: "unsupported" };
  }
  if (getPermissionState() !== "granted") {
    return { ok: false, reason: "denied" };
  }

  // Wait for the service worker to be ready before subscribing.
  let registration: ServiceWorkerRegistration | null = null;
  try {
    registration = await navigator.serviceWorker.ready;
  } catch {
    return { ok: false, reason: "no_sw" };
  }
  if (!registration) {
    return { ok: false, reason: "no_sw" };
  }

  // 1. Fetch the VAPID public key from the backend.
  let vapidKey: string;
  try {
    const resp = await notificationsApi.vapidPublicKey(token);
    const key = (resp as { publicKey?: string })?.publicKey;
    if (!key) {
      return { ok: false, reason: "no_key" };
    }
    vapidKey = key;
  } catch {
    return { ok: false, reason: "no_key" };
  }

  // 2. Subscribe (or reuse an existing subscription).
  let subscription: PushSubscription;
  try {
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      subscription = existing;
    } else {
      subscription = await registration.pushManager.subscribe({
        userVisibleOnly: true,
        // Cast to BufferSource: lib.dom types narrowly require ArrayBuffer-backed
        // views; our Uint8Array backed by a plain ArrayBuffer satisfies this at
        // runtime, and the cast silences the SharedArrayBuffer union quirk.
        applicationServerKey: urlBase64ToUint8Array(vapidKey) as BufferSource,
      });
    }
  } catch {
    return { ok: false, reason: "subscribe_failed" };
  }

  // 3. Send the subscription to the backend. The backend accepts a nested
  //    `subscription` object (the canonical PushSubscription.toJSON() shape).
  const subJson = subscription.toJSON() as {
    endpoint: string;
    keys: { p256dh: string; auth: string };
    expirationTime?: number | null;
  };

  // Guard against incomplete keys (rare but observed on some iOS versions).
  if (!subJson.endpoint || !subJson.keys?.p256dh || !subJson.keys?.auth) {
    return { ok: false, reason: "subscribe_failed" };
  }

  try {
    const resp = await notificationsApi.pushSubscribe(token, {
      subscription: {
        endpoint: subJson.endpoint,
        keys: subJson.keys,
        expirationTime: subJson.expirationTime ?? null,
      },
      platform: detectPlatform(),
      userAgent: typeof navigator !== "undefined" ? navigator.userAgent : undefined,
    });
    const id = (resp as { subscriptionId?: string; id?: string })?.subscriptionId
      ?? (resp as { id?: string })?.id;
    return { ok: true, subscriptionId: id };
  } catch {
    return { ok: false, reason: "send_failed" };
  }
}

/**
 * Remove the push subscription from the browser and notify the backend so it
 * stops sending pushes to this endpoint. Best-effort — never throws.
 */
export async function unsubscribeFromPush(
  token: string
): Promise<{ ok: boolean }> {
  if (isDemoMode()) return { ok: true };
  if (!isPushSupported()) return { ok: false };

  let endpoint: string | undefined;
  try {
    const registration = await navigator.serviceWorker.ready;
    const existing = await registration.pushManager.getSubscription();
    if (existing) {
      endpoint = existing.endpoint;
      await existing.unsubscribe();
    }
  } catch {
    /* ignore — still try to clean up on the backend */
  }

  if (endpoint) {
    try {
      await notificationsApi.pushUnsubscribe(token, { endpoint });
    } catch {
      /* best-effort */
    }
  } else {
    // No local subscription found — ask the backend to remove all devices
    // for this user as a fallback.
    try {
      await notificationsApi.pushUnsubscribe(token, { all: true });
    } catch {
      /* best-effort */
    }
  }
  return { ok: true };
}

/**
 * One-shot helper used right after login: request permission, and if granted,
 * subscribe immediately. Returns the final outcome so the caller can show a
 * toast ("تم تفعيل الإشعارات" / "تعذّر تفعيل الإشعارات").
 *
 * Resolves silently (no toast) when the browser doesn't support push or the
 * user already denied permission — those are not error states.
 */
export async function enablePushAfterLogin(
  token: string
): Promise<PushSubscriptionResult> {
  if (!isPushSupported()) {
    return { ok: false, reason: "unsupported" };
  }
  // If the user previously denied, don't pester them — the browser won't show
  // the prompt again anyway.
  if (getPermissionState() === "denied") {
    return { ok: false, reason: "denied" };
  }
  const permission = await requestNotificationPermission();
  if (permission !== "granted") {
    return { ok: false, reason: "denied" };
  }
  return subscribeToPush(token);
}
