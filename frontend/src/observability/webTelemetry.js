// Website and staff-app telemetry with Grafana Faro: sessions, page views, web vitals and JavaScript errors.
//
// Privacy:
// - Sent to our own API (POST /api/telemetry/web), which passes it to Grafana Alloy. The browser never calls
//   Grafana Cloud, so the visitor's IP address never reaches it; only the country is kept.
// - No user is ever attached. Page URLs lose their query string and fragment (invitation tokens) and ids
//   become ":id". The session id is random and lives in sessionStorage for the tab only.
// - Not loaded on /widget: that page runs inside our clients' websites, and their visitors are not tracked
//   here (chat activity is counted on the server instead).
// - Only errors, web vitals, sessions and page views are collected: no clicks, console output or resource
//   timings, which can carry page text or URLs with ids.
// Production builds only. Set VITE_WEB_TELEMETRY=off to build without it.

const TELEMETRY_URL = '/api/telemetry/web'
const UNTRACKED_PATH_PREFIXES = ['/widget']
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i
const NUMBER_PATTERN = /^\d+$/
const LONG_TOKEN_PATTERN = /^[A-Za-z0-9_-]{20,}$/

let faroApi = null
let pendingPagePath = null
let pendingError = null

function isIdSegment(segment) {
  return UUID_PATTERN.test(segment) || NUMBER_PATTERN.test(segment) || LONG_TOKEN_PATTERN.test(segment)
}

// "/agent/conversations/3f6e…" becomes "/agent/conversations/:id".
export function toPathTemplate(pathname) {
  const template = pathname
    .split('/')
    .map((segment) => (isIdSegment(segment) ? ':id' : segment))
    .join('/')
  return template || '/'
}

export function toSafePageUrl(url) {
  try {
    const parsedUrl = new URL(url)
    return `${parsedUrl.origin}${toPathTemplate(parsedUrl.pathname)}`
  } catch {
    return undefined
  }
}

export function isTrackedPath(pathname) {
  return !UNTRACKED_PATH_PREFIXES.some((prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`))
}

function isWebTelemetryEnabled() {
  return import.meta.env.PROD && import.meta.env.VITE_WEB_TELEMETRY !== 'off' && isTrackedPath(window.location.pathname)
}

export function scrubTelemetryItem(item) {
  const meta = { ...item.meta }
  delete meta.user
  if (meta.page) {
    meta.page = { ...meta.page, url: toSafePageUrl(meta.page.url) }
  }
  return { ...item, meta }
}

function sendPageView(path) {
  faroApi.setView({ name: path })
  faroApi.pushEvent('page_view', { path })
}

// Loads Faro after the page has rendered, so it never delays the first paint.
export async function startWebTelemetry() {
  if (faroApi || !isWebTelemetryEnabled()) {
    return
  }
  try {
    const {
      initializeFaro,
      ErrorsInstrumentation,
      WebVitalsInstrumentation,
      SessionInstrumentation,
      ViewInstrumentation,
    } = await import('@grafana/faro-web-sdk')
    const faro = initializeFaro({
      url: TELEMETRY_URL,
      app: {
        name: 'zenvyro-web',
        version: import.meta.env.VITE_APP_VERSION || 'unknown',
        environment: import.meta.env.MODE,
      },
      instrumentations: [
        new ErrorsInstrumentation(),
        new WebVitalsInstrumentation(),
        new SessionInstrumentation(),
        new ViewInstrumentation(),
      ],
      sessionTracking: { enabled: true, persistent: false },
      preventGlobalExposure: true,
      ignoreUrls: [/\/api\/telemetry\//],
      beforeSend: scrubTelemetryItem,
    })
    faroApi = faro.api
    if (pendingPagePath) {
      sendPageView(pendingPagePath)
      pendingPagePath = null
    }
    if (pendingError) {
      faroApi.pushError(pendingError)
      pendingError = null
    }
  } catch {
    // Telemetry must never break the page.
  }
}

// Errors that an error page caught: the browser does not report those as uncaught, so Faro would miss them (#195).
export function trackError(error) {
  if (!(error instanceof Error) || !isTrackedPath(window.location.pathname)) {
    return
  }
  if (faroApi) {
    faroApi.pushError(error)
  } else {
    pendingError = error
  }
}

export function trackPageView(pathname) {
  if (!isTrackedPath(pathname)) {
    return
  }
  const path = toPathTemplate(pathname)
  if (faroApi) {
    sendPageView(path)
  } else {
    pendingPagePath = path
  }
}
