import './loadProjectEnvironmentFile.js'
import { readEnvironment } from './environmentSchema.js'

const THREE_DAYS_IN_SECONDS = 3 * 24 * 60 * 60
const SEVEN_DAYS_IN_SECONDS = 7 * 24 * 60 * 60

// Checked and with defaults filled in. Stops the start with a list of every problem (environmentSchema.js, #180).
const environment = readEnvironment()

// The chain of a task for each value of the business setting "model tier" (#214). OPENROUTER_MODEL is the default for
// every task. AI_MODELS_<TASK> is a fallback chain for the tier standard: the first model is tried first.
// AI_MODELS_<TASK>_ECONOMY and AI_MODELS_<TASK>_PREMIUM are optional and use the standard chain when empty.
function readModelsByTier(taskName) {
  const useFirstFilled = (...chains) => chains.find((models) => models.length > 0)
  const defaultChain = [environment.OPENROUTER_MODEL || `mock-${taskName.toLowerCase()}`]
  const standard = useFirstFilled(environment[`AI_MODELS_${taskName}`], defaultChain)
  return Object.freeze({
    economy: useFirstFilled(environment[`AI_MODELS_${taskName}_ECONOMY`], standard),
    standard,
    premium: useFirstFilled(environment[`AI_MODELS_${taskName}_PREMIUM`], standard),
  })
}

// 'false' for the database on the same Docker network; 'true' for a managed database (certificate checked);
// 'no-verify' only for a managed database whose certificate cannot be checked.
const DATABASE_SSL_OPTIONS = { true: { rejectUnauthorized: true }, 'no-verify': { rejectUnauthorized: false }, false: false }

export const environmentConfig = Object.freeze({
  // Encrypts the tokens of connected shops (#218) and the secrets of two-step sign-in (#162). null: both are off.
  integrationEncryptionKey: environment.INTEGRATION_ENCRYPTION_KEY ?? null,
  databaseUrl: environment.DATABASE_URL,
  // The connection pool (#178). See src/db/databasePool.js.
  databasePool: Object.freeze({
    maximumConnectionCount: environment.DATABASE_POOL_MAX,
    connectionTimeoutMilliseconds: environment.DATABASE_CONNECTION_TIMEOUT_MS,
    idleTimeoutMilliseconds: 30_000,
    statementTimeoutMilliseconds: environment.DATABASE_STATEMENT_TIMEOUT_MS,
    idleInTransactionTimeoutMilliseconds: environment.DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS,
    ssl: DATABASE_SSL_OPTIONS[environment.DATABASE_SSL],
    applicationName: 'zenvyro-backend',
  }),
  nodeEnvironment: environment.NODE_ENV,
  port: environment.PORT,
  corsAllowedOrigins: environment.CORS_ALLOWED_ORIGINS,
  // Where the staff app runs. Invitation links point here. Defaults to the first allowed CORS origin.
  staffAppBaseUrl: environment.STAFF_APP_BASE_URL ?? environment.CORS_ALLOWED_ORIGINS[0] ?? 'http://localhost:5173',
  invitationDurationSeconds: SEVEN_DAYS_IN_SECONDS,
  // A password reset link works for one hour (#201).
  passwordResetDurationSeconds: 60 * 60,
  // Email verification links (#205) work for 24 hours; ask again for a new one.
  emailVerificationDurationSeconds: 24 * 60 * 60,
  // A change-of-email link (#206) works this long.
  emailChangeDurationSeconds: 24 * 60 * 60,
  sessionCookieName: 'zenvyro_session',
  // bcrypt cost for new password hashes (#145). 12 in production; tests use 4 to stay fast.
  passwordHashCost: environment.PASSWORD_HASH_COST,
  sessionDurationSeconds: THREE_DAYS_IN_SECONDS,
  sessionDurationMilliseconds: THREE_DAYS_IN_SECONDS * 1000,
  // A session nobody used for this long ends before its 3 days are over (#162).
  sessionIdleSeconds: 24 * 60 * 60,
  // Widget visitors keep their chat for longer than staff sessions, so they can come back to it.
  widgetSessionDurationSeconds: 30 * 24 * 60 * 60,
  // Secure unless COOKIE_INSECURE=true (#151), so a forgotten variable never sends the session over plain HTTP.
  // Chrome and Firefox accept Secure cookies on http://localhost, so local development needs no setting.
  isCookieSecure: !environment.COOKIE_INSECURE,
  // Number of reverse proxies in front of the API. Decides which address counts as the client IP.
  trustProxyHopCount: environment.TRUST_PROXY_HOP_COUNT,
  // When true, the API process also runs the background job worker (Copilot reviews, autopilot replies), and
  // their results reach sockets live. Otherwise run `npm run worker`. Unset: true, whatever NODE_ENV is, so a
  // missing variable never leaves customers without replies. Production sets it in docker-compose.prod.yml.
  isJobWorkerInProcess: environment.JOB_WORKER_IN_PROCESS,
  // When true, live events are shared between processes through Postgres (#179). Needed with a separate worker or
  // several API instances. Unset: on exactly when the worker is separate.
  isRealtimeShared: environment.REALTIME_SHARED ?? !environment.JOB_WORKER_IN_PROCESS,
  // Transactional email (#200, docs/email.md). Off unless EMAIL_PROVIDER=resend.
  emailConfig: Object.freeze({
    provider: environment.EMAIL_PROVIDER,
    resendApiKey: environment.RESEND_API_KEY,
    resendBaseUrl: environment.RESEND_BASE_URL,
    fromAddress: environment.EMAIL_FROM,
    replyToAddress: environment.EMAIL_REPLY_TO,
  }),
  aiConfig: Object.freeze({
    // 'openrouter' calls the real provider, 'mock' (default, never in production) is deterministic.
    provider: environment.AI_PROVIDER,
    openRouterApiKey: environment.OPENROUTER_API_KEY,
    openRouterBaseUrl: environment.OPENROUTER_BASE_URL,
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
      businessDailyTokenLimit: environment.AI_BUSINESS_DAILY_TOKEN_LIMIT,
      businessMonthlyTokenLimit: environment.AI_BUSINESS_MONTHLY_TOKEN_LIMIT,
      businessCallsPerMinute: environment.AI_BUSINESS_CALLS_PER_MINUTE,
      platformDailyTokenLimit: environment.AI_PLATFORM_DAILY_TOKEN_LIMIT,
    }),
  }),
})
