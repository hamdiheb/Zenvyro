import { useSyncExternalStore } from 'react'

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

function subscribe(onChange) {
  const mediaQuery = window.matchMedia(REDUCED_MOTION_QUERY)
  mediaQuery.addEventListener('change', onChange)
  return () => mediaQuery.removeEventListener('change', onChange)
}

function readPreference() {
  return window.matchMedia(REDUCED_MOTION_QUERY).matches
}

// True when the visitor asked the system for less motion. Animated sections then show their end state.
export function usePrefersReducedMotion() {
  return useSyncExternalStore(subscribe, readPreference, () => false)
}
