// A failed AI provider call. `code` is stable and is stored in ai_runs.error_code.
// `isRetryable` is true only for the failures a retry on the same model can fix: 429, 5xx and network errors.
export const AI_ERROR_CODES = Object.freeze({
  rateLimited: 'rate_limited',
  providerError: 'provider_error',
  networkError: 'network_error',
  timeout: 'timeout',
  badRequest: 'bad_request',
  invalidOutput: 'invalid_output',
  circuitOpen: 'circuit_open',
  notConfigured: 'not_configured',
  allModelsFailed: 'all_models_failed',
  // The caller stopped waiting (its job timed out or the process is shutting down, #176). Says nothing about
  // the model's health and is never retried.
  cancelled: 'cancelled',
  // The business or the platform used its AI budget (#146). No provider call was made.
  budgetExceeded: 'budget_exceeded',
})

const RETRYABLE_CODES = new Set([
  AI_ERROR_CODES.rateLimited,
  AI_ERROR_CODES.providerError,
  AI_ERROR_CODES.networkError,
])

export class AiProviderError extends Error {
  constructor(code, message, { statusCode = null, retryAfterInMilliseconds = null, budgetScope = null, cause } = {}) {
    super(message, { cause })
    // For budgetExceeded: which limit was reached (see src/ai/aiBudget.js).
    this.budgetScope = budgetScope
    this.name = 'AiProviderError'
    this.code = code
    this.isRetryable = RETRYABLE_CODES.has(code)
    this.statusCode = statusCode
    this.retryAfterInMilliseconds = retryAfterInMilliseconds
  }
}
