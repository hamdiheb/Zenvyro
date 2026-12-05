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

function parseModelList(value, fallbackModel) {
  const models = (value ?? '').split(',').map((model) => model.trim()).filter(Boolean)
  return models.length > 0 ? models : fallbackModel ? [fallbackModel] : []
}

// OPENROUTER_MODEL stays as the single default model for every tier. AI_MODELS_<TIER> is a comma separated
// fallback chain: the first model is tried first. Free ':free' models are for development and CI only.
const defaultModel = process.env.OPENROUTER_MODEL?.trim()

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
  // When true, the API process also runs the background job worker (Copilot reviews, autopilot replies), and
  // their results reach sockets live. Otherwise run `npm run worker`. Unset: true outside production, so a
  // fresh development setup works with only `npm run dev`.
  isJobWorkerInProcess: process.env.JOB_WORKER_IN_PROCESS
    ? process.env.JOB_WORKER_IN_PROCESS === 'true'
    : nodeEnvironment !== 'production',
  aiConfig: Object.freeze({
    // 'openrouter' calls the real provider. Anything else (default 'mock') uses the deterministic mock.
    provider: process.env.AI_PROVIDER === 'openrouter' ? 'openrouter' : 'mock',
    openRouterApiKey: process.env.OPENROUTER_API_KEY ?? '',
    openRouterBaseUrl: (process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').replace(/\/+$/, ''),
    modelsByTier: Object.freeze({
      review: parseModelList(process.env.AI_MODELS_REVIEW, defaultModel ?? 'mock-review'),
      reply: parseModelList(process.env.AI_MODELS_REPLY, defaultModel ?? 'mock-reply'),
      summary: parseModelList(process.env.AI_MODELS_SUMMARY, defaultModel ?? 'mock-summary'),
    }),
    timeoutInMillisecondsByTier: Object.freeze({ review: 12000, reply: 15000, summary: 15000 }),
    retry: Object.freeze({ maximumAttemptCount: 3, baseDelayInMilliseconds: 500, maximumDelayInMilliseconds: 10000 }),
    circuitBreaker: Object.freeze({ failureThreshold: 5, cooldownInMilliseconds: 30000 }),
  }),
})
