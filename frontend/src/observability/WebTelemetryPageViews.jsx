import { useEffect } from 'react'
import { useLocation } from 'react-router-dom'
import { trackPageView } from './webTelemetry.js'

// Reports each route change as a page view (path template only, see webTelemetry.js).
export function WebTelemetryPageViews() {
  const { pathname } = useLocation()
  useEffect(() => {
    trackPageView(pathname)
  }, [pathname])
  return null
}
