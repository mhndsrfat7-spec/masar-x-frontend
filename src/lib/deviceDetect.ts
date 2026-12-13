/**
 * Detect whether the app is running as an installed PWA or on a small (mobile)
 * viewport. Used to pick the entry experience:
 *   - desktop web (>= 768 px, browser)  → LandingPage
 *   - mobile / PWA                       → splash → onboarding → login
 *
 * SSR-safe: returns false on the server (no window) so the desktop landing
 * renders during hydration and the client takes over afterwards.
 */
export function isMobileOrPwaEnvironment(): boolean {
  if (typeof window === "undefined") return false;
  try {
    const standaloneMedia = window.matchMedia?.("(display-mode: standalone)")?.matches;
    const iosStandalone = (window.navigator as unknown as { standalone?: boolean })
      ?.standalone === true;
    const narrowViewport = window.innerWidth < 768;
    return Boolean(standaloneMedia) || iosStandalone || narrowViewport;
  } catch {
    return false;
  }
}
