/* Masar X service worker.
 * Only the static offline fallback is cached. Authenticated API responses,
 * account pages, and user/financial data are deliberately never cached.
 *
 * Web Push: the backend (push-notification.service.ts) sends lock-screen
 * notifications through the browser push service. Without the `push` and
 * `notificationclick` listeners below, those messages arrive but never
 * surface to the user.
 */
const CACHE_NAME = "masar-x-shell-v1";
const OFFLINE_URL = "/offline.html";

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.add(OFFLINE_URL))
  );
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys.filter((key) => key.startsWith("masar-x-shell-") && key !== CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    )
  );
  self.clients.claim();
});

self.addEventListener("fetch", (event) => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/_next/")) return;

  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(async () => {
        const cache = await caches.open(CACHE_NAME);
        return (await cache.match(OFFLINE_URL)) || Response.error();
      })
    );
  }
});

/* ============================================================================
 * Web Push — surface backend lock-screen notifications.
 *
 * Payload formats the backend may send:
 *   1) JSON:  { title, body, url?, icon?, badge?, tag?, data? }
 *   2) Plain text (fallback when the push service strips JSON).
 *
 * `notificationclick` focuses an existing app tab on the target URL when one
 * exists, otherwise opens a new one — never duplicates.
 * ==========================================================================*/

function parsePushPayload(event) {
  // Modern browsers expose event.data.json(); some only expose .text().
  let raw = null;
  try {
    raw = event.data ? event.data.json() : null;
  } catch {
    try {
      raw = event.data ? event.data.text() : null;
    } catch {
      raw = null;
    }
  }
  if (raw && typeof raw === "object") return raw;
  // Plain-text payload → wrap as the body with a generic title.
  return { body: typeof raw === "string" && raw.length ? raw : "" };
}

async function openOrFocusClient(targetUrl) {
  const allClients = await self.clients.matchAll({
    type: "window",
    includeUncontrolled: true,
  });
  // Prefer a tab already on the app origin; navigate it to the target.
  for (const client of allClients) {
    try {
      const clientUrl = new URL(client.url);
      if (clientUrl.origin === self.location.origin) {
        if ("focus" in client) {
          await client.focus();
        }
        if (targetUrl && "navigate" in client) {
          await client.navigate(targetUrl);
        }
        return client;
      }
    } catch {
      // ignore malformed client URLs
    }
  }
  // No existing tab — open a fresh one. openWindow needs a user gesture which
  // notificationclick provides.
  if (targetUrl) {
    try {
      return await self.clients.openWindow(targetUrl);
    } catch {
      return null;
    }
  }
  return null;
}

self.addEventListener("push", (event) => {
  let payload = {};
  try {
    payload = parsePushPayload(event) || {};
  } catch {
    payload = {};
  }
  const title = (payload.title || "مسار إكس | Masar X").toString();
  const body = (payload.body || payload.message || "").toString();
  // Resolve a relative action URL against the service worker's own origin so
  // we never open an unexpected external host.
  let actionUrl = null;
  const rawUrl = payload.url || payload.actionUrl || payload.link;
  if (typeof rawUrl === "string" && rawUrl.trim()) {
    try {
      actionUrl = new URL(rawUrl, self.location.origin).href;
    } catch {
      actionUrl = null;
    }
  }
  const options = {
    body,
    icon: payload.icon || "/icons/icon-192.png",
    badge: payload.badge || "/icons/icon-192.png",
    dir: "rtl",
    lang: "ar",
    tag: payload.tag || "masar-x-notification",
    renotify: true,
    data: {
      url: actionUrl,
      ...(payload.data && typeof payload.data === "object" ? payload.data : {}),
    },
  };
  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const targetUrl =
    (event.notification.data && event.notification.data.url) || "/";
  event.waitUntil(openOrFocusClient(targetUrl));
});

// After a successful SW update, take control of existing tabs immediately so
// push notifications work without requiring a full reload.
self.addEventListener("message", (event) => {
  if (event.data === "SKIP_WAITING") {
    self.skipWaiting();
  }
});
