import { z } from 'zod'
import { parseEncryptionKey } from '../utils/secretBox.js'

// Every setting environmentConfig.js reads, checked once at startup (#180). readEnvironment lists every problem at
// once, so a typo stops the start instead of being ignored (a wrong AI_PROVIDER used to answer customers with the mock).
// Messages never repeat a value that could be a secret.

const COST_RANGE = { minimum: 4, maximum: 15 }
const AI_TASKS = ['REVIEW', 'REPLY', 'SUMMARY']
const LOCAL_HINT = 'On your own machine, set NODE_ENV=development.'

function oneOf(values, fallback) {
  return z.enum(values, { error: (issue) => `must be ${values.join(' or ')}, got "${issue.input}"` }).default(fallback)
}

function wholeNumber({ fallback, minimum = 1, maximum = Number.MAX_SAFE_INTEGER }) {
  const range = maximum === Number.MAX_SAFE_INTEGER ? `of at least ${minimum}` : `between ${minimum} and ${maximum}`
  return z
    .string()
    .refine((text) => /^\d+$/.test(text) && Number(text) >= minimum && Number(text) <= maximum, {
      error: (issue) => `must be a whole number ${range}, got "${issue.input}"`,
    })
    .transform(Number)
    .default(fallback)
}

function webAddress() {
  return z
    .string()
    .refine((text) => /^https?:\/\//.test(text) && URL.canParse(text), 'must be a web address that starts with http:// or https://')
    .transform((text) => text.replace(/\/+$/, ''))
}

function list() {
  return z
    .string()
    .default('')
    .transform((text) => text.split(',').map((item) => item.trim()).filter(Boolean))
}

const booleanText = z
  .enum(['true', 'false'], { error: (issue) => `must be true or false, got "${issue.input}"` })
  .transform((text) => text === 'true')

const modelLists = Object.fromEntries(
  AI_TASKS.flatMap((task) => [`AI_MODELS_${task}`, `AI_MODELS_${task}_ECONOMY`, `AI_MODELS_${task}_PREMIUM`]).map((name) => [name, list()]),
)

const environmentSchema = z.object({
  NODE_ENV: oneOf(['development', 'test', 'production'], 'development'),
  PORT: wholeNumber({ fallback: 4000, maximum: 65_535 }),
  CORS_ALLOWED_ORIGINS: list(),
  STAFF_APP_BASE_URL: webAddress().optional(),
  COOKIE_INSECURE: booleanText.default(false),
  TRUST_PROXY_HOP_COUNT: wholeNumber({ fallback: 0, minimum: 0, maximum: 10 }),
  PASSWORD_HASH_COST: wholeNumber({ fallback: 12, ...COST_RANGE }),
  // 32 random bytes in base64. Unset: connecting a shop (#218) and two-step sign-in (#162) are switched off.
  INTEGRATION_ENCRYPTION_KEY: z
    .string()
    .transform((text, context) => {
      try {
        return parseEncryptionKey(text)
      } catch {
        context.addIssue({ code: 'custom', message: 'must be 32 bytes written in base64 (for example: openssl rand -base64 32)' })
        return z.NEVER
      }
    })
    .optional(),

  DATABASE_URL: z
    .string({ error: 'is not set. Copy .env.example to .env and fill it in' })
    .refine((text) => /^postgres(ql)?:\/\//.test(text), 'must start with postgres:// or postgresql://'),
  DATABASE_SSL: oneOf(['true', 'no-verify', 'false'], 'false'),
  DATABASE_POOL_MAX: wholeNumber({ fallback: 20 }),
  DATABASE_CONNECTION_TIMEOUT_MS: wholeNumber({ fallback: 5_000 }),
  DATABASE_STATEMENT_TIMEOUT_MS: wholeNumber({ fallback: 30_000 }),
  DATABASE_IDLE_IN_TRANSACTION_TIMEOUT_MS: wholeNumber({ fallback: 60_000 }),

  JOB_WORKER_IN_PROCESS: booleanText.default(true),
  REALTIME_SHARED: booleanText.optional(),

  EMAIL_PROVIDER: oneOf(['resend', 'none'], 'none'),
  RESEND_API_KEY: z.string().default(''),
  RESEND_BASE_URL: webAddress().default('https://api.resend.com'),
  EMAIL_FROM: z.string().default('Zenvyro <no-reply@zenvyro.site>'),
  EMAIL_REPLY_TO: z.string().default(''),

  AI_PROVIDER: oneOf(['openrouter', 'mock'], 'mock'),
  OPENROUTER_API_KEY: z.string().default(''),
  OPENROUTER_BASE_URL: webAddress().default('https://openrouter.ai/api/v1'),
  OPENROUTER_MODEL: z.string().default(''),
  ...modelLists,
  AI_BUSINESS_DAILY_TOKEN_LIMIT: wholeNumber({ fallback: 500_000 }),
  AI_BUSINESS_MONTHLY_TOKEN_LIMIT: wholeNumber({ fallback: 5_000_000 }),
  AI_BUSINESS_CALLS_PER_MINUTE: wholeNumber({ fallback: 60 }),
  AI_PLATFORM_DAILY_TOKEN_LIMIT: wholeNumber({ fallback: 10_000_000 }),
})

// An empty line in .env ("PORT=") means the same as no line.
function readFilledValues(source) {
  return Object.fromEntries(
    Object.keys(environmentSchema.shape)
      .map((name) => [name, source[name]?.trim()])
      .filter(([, value]) => value),
  )
}

// Rules between settings. They read the raw text, so they are reported together with the problems of single settings.
function findCombinationProblems(values) {
  const problems = []
  if (values.EMAIL_PROVIDER === 'resend' && !values.RESEND_API_KEY) {
    problems.push('EMAIL_PROVIDER is resend but RESEND_API_KEY is empty. Set the key or remove EMAIL_PROVIDER.')
  }
  if (values.AI_PROVIDER === 'openrouter') {
    if (!values.OPENROUTER_API_KEY) {
      problems.push('AI_PROVIDER is openrouter but OPENROUTER_API_KEY is empty.')
    }
    const tasksWithoutModel = AI_TASKS.filter((task) => !values.OPENROUTER_MODEL && !values[`AI_MODELS_${task}`])
    if (tasksWithoutModel.length > 0) {
      problems.push(`AI_PROVIDER is openrouter but no model is set for ${tasksWithoutModel.join(', ')}. Set OPENROUTER_MODEL.`)
    }
  }
  return values.NODE_ENV === 'production' ? [...problems, ...findProductionProblems(values)] : problems
}

// NODE_ENV=production means the API is on the public internet (#151). Refuse to start with a setting that is only
// safe on a developer's machine, instead of running with it silently.
function findProductionProblems(values) {
  const problems = []
  const origins = list().parse(values.CORS_ALLOWED_ORIGINS)
  const insecureOrigins = origins.filter((origin) => !origin.startsWith('https://'))
  if (origins.length === 0) {
    problems.push('CORS_ALLOWED_ORIGINS must list the web app when NODE_ENV=production.')
  }
  if (insecureOrigins.length > 0) {
    problems.push(`CORS_ALLOWED_ORIGINS must only list https:// origins when NODE_ENV=production, got ${insecureOrigins.join(', ')}. ${LOCAL_HINT}`)
  }
  if (values.COOKIE_INSECURE === 'true') {
    problems.push('COOKIE_INSECURE=true is for local HTTP only and cannot be used when NODE_ENV=production.')
  }
  if (values.AI_PROVIDER !== 'openrouter') {
    problems.push(`AI_PROVIDER must be openrouter when NODE_ENV=production: the mock would answer real customers. ${LOCAL_HINT}`)
  }
  return problems
}

export function readEnvironment(source = process.env) {
  const values = readFilledValues(source)
  const result = environmentSchema.safeParse(values)
  const problems = [
    ...(result.error?.issues ?? []).map((issue) => `${issue.path.join('.')} ${issue.message}`),
    ...findCombinationProblems(values),
  ]
  if (problems.length > 0) {
    throw new Error(`The settings in .env are not right:\n${problems.map((problem) => `  - ${problem}`).join('\n')}`)
  }
  return result.data
}
