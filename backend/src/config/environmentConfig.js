import './loadProjectEnvironmentFile.js'

const databaseUrl = process.env.DATABASE_URL

if (!databaseUrl) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.')
}

const THREE_DAYS_IN_SECONDS = 3 * 24 * 60 * 60
const SEVEN_DAYS_IN_SECONDS = 7 * 24 * 60 * 60
const nodeEnvironment = process.env.NODE_ENV ?? 'development'
const corsAllowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

export const environmentConfig = Object.freeze({
  databaseUrl,
  nodeEnvironment,
  port: Number(process.env.PORT ?? 4000),
  corsAllowedOrigins,
  // Where the staff app runs. Invitation links point here. Defaults to the first allowed CORS origin.
  staffAppBaseUrl: (process.env.STAFF_APP_BASE_URL ?? corsAllowedOrigins[0] ?? 'http://localhost:5173')
    .replace(/\/+$/, ''),
  invitationDurationSeconds: SEVEN_DAYS_IN_SECONDS,
  sessionCookieName: 'zenvyro_session',
  sessionDurationSeconds: THREE_DAYS_IN_SECONDS,
  sessionDurationMilliseconds: THREE_DAYS_IN_SECONDS * 1000,
  // Widget visitors keep their chat for longer than staff sessions, so they can come back to it.
  widgetSessionDurationSeconds: 30 * 24 * 60 * 60,
  isCookieSecure: nodeEnvironment === 'production',
  // Number of reverse proxies in front of the API. Decides which address counts as the client IP.
  trustProxyHopCount: Number(process.env.TRUST_PROXY_HOP_COUNT ?? 0),
  geoIpLookupBaseUrl: (process.env.GEO_IP_LOOKUP_BASE_URL ?? '').replace(/\/+$/, ''),
  restCountriesBaseUrl: (process.env.REST_COUNTRIES_BASE_URL ?? '').replace(/\/+$/, ''),
  // When true, the API process also runs the background job worker. Otherwise run `npm run worker`.
  isJobWorkerInProcess: process.env.JOB_WORKER_IN_PROCESS === 'true',
})
