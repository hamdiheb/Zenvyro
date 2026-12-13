import express from 'express'
import { logger } from '../observability/logger.js'

// POST /api/telemetry/web: Grafana Faro in the website and staff app sends its browser telemetry here (page
// views, web vitals, JavaScript errors). It is passed on to Grafana Alloy on the private Docker network, so
// the browser never talks to Grafana Cloud and the visitor's IP address is never forwarded.
//
// The browser gets 202 at once: telemetry must never slow the page down or show an error. Without
// FARO_RECEIVER_URL (development, tests) the payload is dropped with 204.

const FORWARD_TIMEOUT_MILLISECONDS = 2000
const WARNING_INTERVAL_MILLISECONDS = 60_000
// Set by Vercel on requests it forwards: the visitor's country, the only location detail kept.
const COUNTRY_HEADER_NAME = 'x-vercel-ip-country'
const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
}

function withoutQueryAndFragment(url) {
  return typeof url === 'string' ? url.split(/[?#]/)[0] : url
}

// Defence in depth: the browser already strips these, but a payload is never trusted.
export function sanitizeWebTelemetryPayload(payload, { countryCode } = {}) {
  const meta = isPlainObject(payload.meta) ? { ...payload.meta } : {}
  delete meta.user
  if (isPlainObject(meta.page)) {
    meta.page = { ...meta.page, url: withoutQueryAndFragment(meta.page.url) }
  }
  const session = isPlainObject(meta.session) ? { ...meta.session } : {}
  const sessionAttributes = isPlainObject(session.attributes) ? { ...session.attributes } : {}
  delete sessionAttributes.country
  if (COUNTRY_CODE_PATTERN.test(countryCode ?? '')) {
    sessionAttributes.country = countryCode
  }
  meta.session = { ...session, attributes: sessionAttributes }
  return { ...payload, meta }
}

export function createWebTelemetryRoutes({
  receiverUrl = process.env.FARO_RECEIVER_URL,
  fetchFunction = fetch,
} = {}) {
  const router = express.Router()
  let lastWarningAt = 0

  function warnAtMostEveryMinute(message) {
    const now = Date.now()
    if (now - lastWarningAt >= WARNING_INTERVAL_MILLISECONDS) {
      lastWarningAt = now
      logger.warn(message)
    }
  }

  // The body is parsed by the app's express.json (100 kB limit) before this route.
  router.post('/web', (request, response) => {
    if (!isPlainObject(request.body) || !isPlainObject(request.body.meta)) {
      response.status(400).json({ error: 'Expected a Faro payload.' })
      return
    }
    if (!receiverUrl) {
      response.status(204).end()
      return
    }

    const payload = sanitizeWebTelemetryPayload(request.body, { countryCode: request.get(COUNTRY_HEADER_NAME) })
    response.status(202).end()

    fetchFunction(receiverUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(FORWARD_TIMEOUT_MILLISECONDS),
    })
      .then((receiverResponse) => {
        if (!receiverResponse.ok) {
          warnAtMostEveryMinute(`Web telemetry receiver answered ${receiverResponse.status}; payloads are being dropped.`)
        }
      })
      .catch((error) => {
        warnAtMostEveryMinute(`Web telemetry receiver unreachable (${error.name}); payloads are being dropped.`)
      })
  })

  return router
}
