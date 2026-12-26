import { useSyncExternalStore } from 'react'

function subscribe(onChange) {
  document.addEventListener('visibilitychange', onChange)
  return () => document.removeEventListener('visibilitychange', onChange)
}

// False while the tab is in the background or the window is minimised.
export function useIsPageVisible() {
  return useSyncExternalStore(subscribe, () => document.visibilityState === 'visible')
}
