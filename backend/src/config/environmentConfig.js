import './loadProjectEnvironmentFile.js'
import { parseEncryptionKey } from '../utils/secretBox.js'

const databaseUrl = process.env.DATABASE_URL

if (!databaseUrl) {
  throw new Error('DATABASE_URL is not set. Copy .env.example to .env and fill it in.')
}

const THREE_DAYS_IN_SECONDS = 3 * 24 * 60 * 60
const SEVEN_DAYS_IN_SECONDS = 7 * 24 * 60 * 60
const nodeEnvironment = process.env.NODE_ENV ?? 'development'
// Only for local HTTP on an address the browser does not treat as secure. See isCookieSecure below.
const isCookieInsecure = process.env.COOKIE_INSECURE === 'true'
const corsAllowedOrigins = (process.env.CORS_ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean)

// NODE_ENV=production means the API is on the public internet (#151). Refuse to start with a setting that is only
// safe on a developer's machine, instead of running with it silently.
function assertSafeProductionSettings() {
  if (nodeEnvironment !== 'production') {
    return
  }
  const insecureOrigins = corsAllowedOrigins.filter((origin) => !origin.startsWith('https://'))
  if (insecureOrigins.length > 0) {
    throw new Error(
      `CORS_ALLOWED_ORIGINS must only list https:// origins when NODE_ENV=production, got ${insecureOrigins.join(', ')}. ` +
        'On your own machine, set NODE_ENV=development.',
    )
  }
  if (isCookieInsecure) {
    throw new Error('COOKIE_INSECURE=true is for local HTTP only and cannot be used when NODE_ENV=production.')
  }
}

function parseModelList(value, fallbackModel) {
  const models = (value ?? '').split(',').map((model) => model.trim()).filter(Boolean)
  return models.length > 0 ? models : fallbackModel ? [fallbackModel] : []
}

// OPENROUTER_MODEL is the default model for every task. AI_MODELS_<TASK> is a comma separated fallback chain: the
// first model is tried first. Free ':free' models are for development and CI only.
const defaultModel = process.env.OPENROUTER_MODEL?.trim()

// The chain of a task for each value of the business setting "model tier" (#214). AI_MODELS_<TASK> is standard;
// AI_MODELS_<TASK>_ECONOMY and AI_MODELS_<TASK>_PREMIUM are optional and use the standard chain when empty.
function readModelsByTier(taskName) {
  const standard = parseModelList(process.env[`AI_MODELS_${taskName}`], defaultModel || `mock-${taskName.toLowerCase()}`)
  const readTier = (tierName) => {
    const models = parseModelList(process.env[`AI_MODELS_${taskName}_${tierName}`])
    return models.length > 0 ? models : standard
  }
  return Object.freeze({ economy: readTier('ECONOMY'), standard, premium: readTier('PREMIUM') })
}

function readPositiveInteger(name, fallback) {
  const rawValue = process.env[name]
  if (rawValue === undefined || rawValue.trim() === '') {
    return fallback
  }
  const value = Number(rawValue)
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${name} must be a positive whole number, got "${rawValue}".`)
  }
  return value
}

function readEmailConfig() {
  const resendApiKey = process.env.RESEND_API_KEY?.trim() ?? ''
  const isResend = process.env.EMAIL_PROVIDER === 'resend'
  if (isResend && !resendApiKey) {
    throw new Error('EMAIL_PROVIDER is resend but RESEND_API_KEY is empty. Set the key or remove EMAIL_PROVIDER.')
  }
  return Object.freeze({
    provider: isResend ? 'resend' : 'none',
    resendApiKey,
    resendBaseUrl: (process.env.RESEND_BASE_URL ?? 'https://api.resend.com').replace(/\/+$/, ''),
    fromAddress: process.env.EMAIL_FROM?.trim() || 'Zenvyro <no-reply@zenvyro.site>',
    replyToAddress: process.env.EMAIL_REPLY_TO?.trim() ?? '',
  })
}

function readPasswordHashCost() {
  const cost = readPositiveInteger('PASSWORD_HASH_COST', 12)
  if (cost < 4 || cost > 15) {
    throw new Error(`PASSWORD_HASH_COST must be between 4 and 15, got ${cost}.`)
  }
  return cost
}

// DATABASE_SSL: unset or 'false' for the database on the same Docker network; 'true' for a managed database
// (certificate checked); 'no-verify' only for a managed database whose certificate cannot be checked.
function readDatabaseSsl() {
  const value = (process.env.DATABASE_SSL ?? 'false').trim()
  if (value === 'true') return { rejectUnauthorized: true }
  if (value === 'no-verify') return { rejectUnauthorized: false }
  if (value === 'false') return false
  throw new Error(`DATABASE_SSL must be true, no-verify or false, got "${value}".`)
}

// INTEGRATION_ENCRYPTION_KEY (#218): 32 random bytes in base64 (openssl rand -base64 32). Encrypts the access tokens of
// connected shops. Unset means the shop connection is switched off; a wrong key stops the start, so it is noticed at once.
function readIntegrationEncryptionKey() {
  const value = process.env.INTEGRATION_ENCRYPTION_KEY?.trim()
  return value ? parseEncryptionKey(value) : null
}

assertSafeProductionSettings()

const isJobWorkerInProcess = process.env.JOB_WORKER_IN_PROCESS
  ? process.env.JOB_WORKER_IN_PROCESS === 'true'
  : true

export const environmentConfig = Object.freeze({
  integrationEncryptionKey: readIntegrationEncryptionKey(),
  databaseUrl,
  // The connection pool (#178). See src/db/databasePool.js.
  databasePool: Object.freeze({
    maximumConnectionCount: readPositiveInteger('DATABASE_POOL_MAX', 20),
    connectionTimeoutMilliseconds: readPositiveInteger('DATABASE_CONNECTION_TIMEOUT_MS', 5_000),
    idleTimeoutMilliseconds: 30_000,
    statementTimeoutMilliseconds: readPositiveInteger('DATABASE_STATEMENT_TIMEOUT_MS', 30_000),
    idleInTransactionTimeoutMilliseconds: readPositiveInteger('DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS', 60_000),
    ssl: readDatabaseSsl(),
    applicationName: 'zenvyro-backend',
  }),
  nodeEnvironment,
  port: Number(process.env.PORT ?? 4000),
  corsAllowedOrigins,
  // Where the staff app runs. Invitation links point here. Defaults to the first allowed CORS origin.
  staffAppBaseUrl: (process.env.STAFF_APP_BASE_URL ?? corsAllowedOrigins[0] ?? 'http://localhost:5173')
    .replace(/\/+$/, ''),
  invitationDurationSeconds: SEVEN_DAYS_IN_SECONDS,
  // A password reset link works for one hour (#201).
  passwordResetDurationSeconds: 60 * 60,
  // Email verification links (#205) work for 24 hours; ask again for a new one.
  emailVerificationDurationSeconds: 24 * 60 * 60,
  // A change-of-email link (#206) works this long.
  emailChangeDurationSeconds: 24 * 60 * 60,
  sessionCookieName: 'zenvyro_session',
  // bcrypt cost for new password hashes (#145). 12 in production; tests use 4 to stay fast.
  passwordHashCost: readPasswordHashCost(),
  sessionDurationSeconds: THREE_DAYS_IN_SECONDS,
  sessionDurationMilliseconds: THREE_DAYS_IN_SECONDS * 1000,
  // A session nobody used for this long ends before its 3 days are over (#162).
  sessionIdleSeconds: 24 * 60 * 60,
  // Widget visitors keep their chat for longer than staff sessions, so they can come back to it.
  widgetSessionDurationSeconds: 30 * 24 * 60 * 60,
  // Secure unless COOKIE_INSECURE=true (#151), so a forgotten variable never sends the session over plain HTTP.
  // Chrome and Firefox accept Secure cookies on http://localhost, so local development needs no setting.
  isCookieSecure: !isCookieInsecure,
  // Number of reverse proxies in front of the API. Decides which address counts as the client IP.
  trustProxyHopCount: Number(process.env.TRUST_PROXY_HOP_COUNT ?? 0),
  // When true, the API process also runs the background job worker (Copilot reviews, autopilot replies), and
  // their results reach sockets live. Otherwise run `npm run worker`. Unset: true, whatever NODE_ENV is, so a
  // missing variable never leaves customers without replies. Production sets it in docker-compose.prod.yml.
  isJobWorkerInProcess,
  // When true, live events are shared between processes through Postgres (#179). Needed with a separate worker or
  // several API instances. Unset: on exactly when the worker is separate.
  isRealtimeShared: process.env.REALTIME_SHARED
    ? process.env.REALTIME_SHARED === 'true'
    : !isJobWorkerInProcess,
  // Transactional email (#200, docs/email.md). Off unless EMAIL_PROVIDER=resend and RESEND_API_KEY are set.
  emailConfig: readEmailConfig(),
  aiConfig: Object.freeze({
    // 'openrouter' calls the real provider. Anything else (default 'mock') uses the deterministic mock.
    provider: process.env.AI_PROVIDER === 'openrouter' ? 'openrouter' : 'mock',
    openRouterApiKey: process.env.OPENROUTER_API_KEY ?? '',
    openRouterBaseUrl: (process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1').replace(/\/+$/, ''),
    modelsByTask: Object.freeze({
      review: readModelsByTier('REVIEW'),
      reply: readModelsByTier('REPLY'),
      summary: readModelsByTier('SUMMARY'),
    }),
    timeoutInMillisecondsByTask: Object.freeze({ review: 12000, reply: 15000, summary: 15000 }),
    retry: Object.freeze({ maximumAttemptCount: 3, baseDelayInMilliseconds: 500, maximumDelayInMilliseconds: 10000 }),
    circuitBreaker: Object.freeze({ failureThreshold: 5, cooldownInMilliseconds: 30000 }),
    // Spend limits (#146), in tokens (input + output) and calls. Starting values to tune against real usage;
    // one business can be given its own token limits in business_ai_settings.
    budget: Object.freeze({
      businessDailyTokenLimit: readPositiveInteger('AI_BUSINESS_DAILY_TOKEN_LIMIT', 500_000),
      businessMonthlyTokenLimit: readPositiveInteger('AI_BUSINESS_MONTHLY_TOKEN_LIMIT', 5_000_000),
      businessCallsPerMinute: readPositiveInteger('AI_BUSINESS_CALLS_PER_MINUTE', 60),
      platformDailyTokenLimit: readPositiveInteger('AI_PLATFORM_DAILY_TOKEN_LIMIT', 10_000_000),
    }),
  }),
})
