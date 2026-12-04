import { ApplicationError } from '../utils/applicationError.js'

const INTERNAL_ERROR_MESSAGE = 'Something went wrong. Please try again.'
const FIRST_SERVER_ERROR_STATUS = 500

// Turns expected errors into JSON with their status code. Anything else becomes a generic 500,
// so internal details (SQL text, stack traces) never reach the client.
// Every 5xx is logged with its stack, route, request id and the signed-in business/user, so it can be diagnosed.
// Express identifies this as an error handler by its four-argument signature.
export function errorHandlerMiddleware(error, request, response, _nextFunction) {
  if (error instanceof ApplicationError) {
    if (error.statusCode < FIRST_SERVER_ERROR_STATUS) {
      return response.status(error.statusCode).json({ error: error.message })
    }
    logServerError(request, error)
    return response.status(error.statusCode).json({ error: error.message, requestId: request.requestId })
  }

  // Malformed JSON bodies come from express.json() with a 4xx status and a safe message.
  if (error.type === 'entity.parse.failed') {
    return response.status(400).json({ error: 'Request body must be valid JSON.' })
  }

  logServerError(request, error)
  return response.status(500).json({ error: INTERNAL_ERROR_MESSAGE, requestId: request.requestId })
}

// One JSON line per failure, so it stays grep-able and can move to a structured logger later (#52).
// Never logs the request body, query string, cookies or the Authorization header.
function logServerError(request, error) {
  console.error(
    JSON.stringify({
      level: 'error',
      message: 'Request failed',
      requestId: request.requestId,
      method: request.method,
      path: request.originalUrl.split('?')[0],
      ...describeRequester(request),
      error: describeError(error),
    }),
  )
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

// Keeps the stack and the PostgreSQL fields that identify the failure (code, constraint, table, column).
// pg's `detail` is left out because it can contain row values such as email addresses.
function describeError(error) {
  if (!(error instanceof Error)) {
    return { message: String(error) }
  }
  const errorDescription = {
    name: error.name,
    message: error.message,
    stack: error.stack,
  }
  for (const fieldName of ['code', 'constraint', 'table', 'column']) {
    if (error[fieldName] !== undefined) {
      errorDescription[fieldName] = error[fieldName]
    }
  }
  if (error.cause !== undefined) {
    errorDescription.cause = describeError(error.cause)
  }
  return errorDescription
}
