import { useSyncExternalStore } from "react"

const MOBILE_BREAKPOINT = 768

export function useIsMobile() {
  const query = `(max-width: ${MOBILE_BREAKPOINT - 1}px)`
  const subscribe = (onStoreChange: () => void) => {
    const mediaQuery = window.matchMedia(query)
    mediaQuery.addEventListener("change", onStoreChange)
    return () => mediaQuery.removeEventListener("change", onStoreChange)
  }
  const getSnapshot = () => window.matchMedia(query).matches

  // Server rendering defaults to desktop; hydration reconciles with the actual
  // viewport without a setState effect or an intermediate stale value.
  return useSyncExternalStore(subscribe, getSnapshot, () => false)
}
