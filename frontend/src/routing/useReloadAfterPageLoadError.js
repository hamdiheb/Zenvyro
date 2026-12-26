import { useEffect } from 'react'
import { useRouteError } from 'react-router-dom'
import { claimReload, PageLoadError } from './pageLoading.js'

// For error pages: reloads once when the page's own file could not be loaded (see pageLoading.js).
export function useReloadAfterPageLoadError() {
  const error = useRouteError()
  useEffect(() => {
    if (error instanceof PageLoadError && claimReload()) {
      window.location.reload()
    }
  }, [error])
}
