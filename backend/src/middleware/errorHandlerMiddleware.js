import { DomainError } from '../shared/errors.js'
import { describeError, logger } from '../observability/logger.js'
import { isDatabaseUnavailableError } from '../db/databaseErrors.js'

const INTERNAL_ERROR_MESSAGE = 'Something went wrong. Please try again.'
const FIRST_SERVER_ERROR_STATUS = 500
// The only place that knows which HTTP status a domain error gets (#182).
const HTTP_STATUS_BY_ERROR_CODE = Object.freeze({
  validation_failed: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  rule_violation: 422,
  too_many_attempts: 429,
  operation_failed: 500,
  unavailable: 503,
})
const DATABASE_UNAVAILABLE_MESSAGE = 'The service is busy. Please try again in a moment.'
const DATABASE_UNAVAILABLE_RETRY_AFTER_SECONDS = '5'

// Turns expected errors into JSON with their status code. Anything else becomes a generic 500,
// so internal details (SQL text, stack traces) never reach the client.
// Every 5xx is logged with its stack, route, request id and the signed-in business/user, so it can be diagnosed.
// Express identifies this as an error handler by its four-argument signature.
export function errorHandlerMiddleware(error, request, response, _nextFunction) {
  if (error instanceof DomainError) {
    const statusCode = HTTP_STATUS_BY_ERROR_CODE[error.code] ?? FIRST_SERVER_ERROR_STATUS
    if (statusCode < FIRST_SERVER_ERROR_STATUS) {
      return response.status(statusCode).json({ error: error.message })
    }
    logServerError(request, error)
    return response.status(statusCode).json({ error: error.message, requestId: request.requestId })
  }

  // Malformed JSON bodies come from express.json() with a 4xx status and a safe message.
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ error: 'Request body must be valid JSON.' })
  }

  // No free database connection in time, a statement timeout, or the database restarting (#178): fail fast
  // with 503 so the client retries, instead of hanging or reporting a bug.
  if (isDatabaseUnavailableError(error)) {
    logServerError(request, error)
    response.set('Retry-After', DATABASE_UNAVAILABLE_RETRY_AFTER_SECONDS)
    return response.status(503).json({ error: DATABASE_UNAVAILABLE_MESSAGE, requestId: request.requestId })
  }

  logServerError(request, error)
  return response.status(500).json({ error: INTERNAL_ERROR_MESSAGE, requestId: request.requestId })
}

// One JSON record per failure (with the trace id in production, see observability/logger.js).
// Never logs the request body, query string, cookies or the Authorization header.
function logServerError(request, error) {
  logger.event('error', {
    message: 'Request failed',
    requestId: request.requestId,
    method: request.method,
    path: request.originalUrl.split('?')[0],
    ...describeRequester(request),
    error: describeError(error),
  })
}

// Staff requests carry authenticatedUser; widget requests carry widgetSession (a database row).
function describeRequester(request) {
  if (request.authenticatedUser) {
    return { businessId: request.authenticatedUser.businessId, userId: request.authenticatedUser.id }
  }
  if (request.widgetSession) {
    return { businessId: request.widgetSession.business_id, customerId: request.widgetSession.customer_id }
  }
  return {}
}
