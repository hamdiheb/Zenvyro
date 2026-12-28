import { createPostgresRateLimiter } from './postgresRateLimiter.js'
import { logger } from '../observability/logger.js'
import { recordRateLimited } from '../observability/metrics.js'

// Express middleware for the rate limits of one route (#145). Each rule has:
//   name               shown in logs and metrics, for example 'sign-in:ip'
//   limit              hits allowed per window
//   windowMilliseconds the window length
//   key(request)       what is counted: an IP, an email, a widget key. A rule whose key is empty is skipped.
//   countOnStatus      optional: count only responses with these status codes (for example [401], so only
//                      failed sign-ins count towards an account's lockout). Checked before the request runs,
//                      counted after it answers.
// Over the limit: 429 with Retry-After, before any work (and before any password hashing).

const DEFAULT_MESSAGE = 'Too many requests. Please wait a moment and try again.'

let sharedLimiter = null
function getSharedLimiter() {
  sharedLimiter ??= createPostgresRateLimiter()
  return sharedLimiter
}

export function rateLimit(rules, { limiter, message = DEFAULT_MESSAGE } = {}) {
  return async function rateLimitMiddleware(request, response, nextFunction) {
    const activeLimiter = limiter ?? getSharedLimiter()
    try {
      for (const rule of rules) {
        const keyValue = rule.key(request)
        if (!keyValue) {
          continue
        }
        const key = `${rule.name}:${String(keyValue).toLowerCase()}`
        const decision = rule.countOnStatus
          ? await activeLimiter.check(key, rule)
          : await activeLimiter.consume(key, rule)
        if (!decision.isAllowed) {
          recordRateLimited(rule.name)
          logger.warn(`Rate limit ${rule.name} reached`, { path: request.baseUrl + request.path, requestId: request.requestId })
          response.set('Retry-After', String(decision.retryAfterSeconds))
          response.status(429).json({ error: message })
          return
        }
        if (rule.countOnStatus) {
          response.on('finish', () => {
            if (rule.countOnStatus.includes(response.statusCode)) {
              activeLimiter.consume(key, rule)
            }
          })
        }
      }
    } catch (error) {
      nextFunction(error)
      return
    }
    nextFunction()
  }
}

const MINUTE = 60_000

// The limits of each public route. The IP is request.ip, so TRUST_PROXY_HOP_COUNT must be right in production.
export const RATE_LIMIT_RULES = Object.freeze({
  signIn: [
    { name: 'sign-in:ip', limit: 50, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip },
    // Lockout of one account after repeated wrong passwords, whatever the IP.
    {
      name: 'sign-in:email-failures',
      limit: 5,
      windowMilliseconds: 15 * MINUTE,
      key: (request) => request.body?.email,
      countOnStatus: [401],
    },
  ],
  signInCode: [{ name: 'sign-in-code:ip', limit: 50, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip }],
  // Per email too: every sign-up sends that address an email (#153).
  signUp: [
    { name: 'sign-up:ip', limit: 10, windowMilliseconds: 60 * MINUTE, key: (request) => request.ip },
    {
      name: 'sign-up:email',
      limit: 5,
      windowMilliseconds: 60 * MINUTE,
      key: (request) => String(request.body?.email ?? '').trim().toLowerCase(),
    },
  ],
  acceptInvitation: [{ name: 'accept-invitation:ip', limit: 20, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip }],
  // The invitation page loads its preview once per visit (#207).
  previewInvitation: [{ name: 'invitation-preview:ip', limit: 60, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip }],
  // Per IP, and per email so nobody can flood one person's inbox with reset emails (#201).
  forgotPassword: [
    { name: 'forgot-password:ip', limit: 10, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip },
    {
      name: 'forgot-password:email',
      limit: 3,
      windowMilliseconds: 60 * MINUTE,
      key: (request) => String(request.body?.email ?? '').trim().toLowerCase(),
    },
  ],
  resetPassword: [{ name: 'reset-password:ip', limit: 20, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip }],
  // Email verification (#205): confirming per IP, and new links per user so nobody floods an inbox.
  verifyEmail: [{ name: 'verify-email:ip', limit: 20, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip }],
  resendVerificationEmail: [
    { name: 'verification-email:user', limit: 3, windowMilliseconds: 60 * MINUTE, key: (request) => request.authenticatedUser?.id },
  ],
  // Read when a visitor opens the chat for the first time (#209).
  getWidgetSettings: [{ name: 'widget-settings:ip', limit: 120, windowMilliseconds: 10 * MINUTE, key: (request) => request.ip }],
  // The help tab of the chat (#228): the list, each search and each article.
  readHelpArticles: [{ name: 'help-articles:ip', limit: 240, windowMilliseconds: 10 * MINUTE, key: (request) => request.ip }],
  startWidgetSession: [
    { name: 'widget-session:ip', limit: 30, windowMilliseconds: 10 * MINUTE, key: (request) => request.ip },
    { name: 'widget-session:widget-key', limit: 600, windowMilliseconds: 10 * MINUTE, key: (request) => request.body?.widgetKey },
  ],
  postWidgetMessage: [
    { name: 'widget-message:session', limit: 30, windowMilliseconds: MINUTE, key: (request) => request.widgetSession?.id },
    { name: 'widget-message:ip', limit: 120, windowMilliseconds: MINUTE, key: (request) => request.ip },
  ],
  rateWidgetConversation: [
    { name: 'widget-rating:session', limit: 10, windowMilliseconds: MINUTE, key: (request) => request.widgetSession?.id },
  ],
  // The owner confirms a workspace deletion with their password (#203): limit wrong guesses per account.
  scheduleWorkspaceDeletion: [
    {
      name: 'workspace-deletion:user-failures',
      limit: 5,
      windowMilliseconds: 15 * MINUTE,
      key: (request) => request.authenticatedUser?.id,
      countOnStatus: [403],
    },
  ],
  // Making or replacing the identity secret (#217): a few times an hour per account is plenty.
  identitySecret: [
    {
      name: 'identity-secret:user',
      limit: 10,
      windowMilliseconds: 60 * MINUTE,
      key: (request) => request.authenticatedUser?.id,
    },
  ],
  // Connecting a shop calls the shop's API (#218): a few tries an hour per account.
  connectShop: [
    { name: 'connect-shop:user', limit: 10, windowMilliseconds: 60 * MINUTE, key: (request) => request.authenticatedUser?.id },
  ],
  // The public API (#240): per key, and wrong keys per IP.
  publicApi: [{ name: 'public-api:key', limit: 120, windowMilliseconds: MINUTE, key: (request) => request.apiKey?.id }],
  publicApiWrongKey: [
    { name: 'public-api:ip-failures', limit: 30, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip, countOnStatus: [401] },
  ],
  // New keys and webhooks, and test events, which make the server send a request.
  changeIntegrations: [
    { name: 'change-integrations:user', limit: 30, windowMilliseconds: 60 * MINUTE, key: (request) => request.authenticatedUser?.id },
  ],
  // Order lookups for the inbox call the shop's API: a generous limit per account.
  shopOrders: [
    { name: 'shop-orders:user', limit: 120, windowMilliseconds: MINUTE, key: (request) => request.authenticatedUser?.id },
  ],
  // Account settings (#206): wrong current passwords per account, and change-of-email requests per account so
  // nobody floods an inbox. Confirming a link is limited per IP, like the other emailed links.
  changePassword: [
    {
      name: 'change-password:user-failures',
      limit: 5,
      windowMilliseconds: 15 * MINUTE,
      key: (request) => request.authenticatedUser?.id,
      countOnStatus: [403],
    },
  ],
  requestEmailChange: [
    {
      name: 'email-change:user-failures',
      limit: 5,
      windowMilliseconds: 15 * MINUTE,
      key: (request) => request.authenticatedUser?.id,
      countOnStatus: [403],
    },
    { name: 'email-change:user', limit: 5, windowMilliseconds: 60 * MINUTE, key: (request) => request.authenticatedUser?.id },
  ],
  confirmEmailChange: [
    { name: 'confirm-email-change:ip', limit: 20, windowMilliseconds: 15 * MINUTE, key: (request) => request.ip },
  ],
  // The owner confirms an ownership transfer with their password (#207): same limit on wrong guesses.
  transferOwnership: [
    {
      name: 'ownership-transfer:user-failures',
      limit: 5,
      windowMilliseconds: 15 * MINUTE,
      key: (request) => request.authenticatedUser?.id,
      countOnStatus: [403],
    },
  ],
})
