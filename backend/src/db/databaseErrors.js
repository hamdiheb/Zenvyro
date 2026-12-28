// Errors that mean "the database cannot serve this request right now", as opposed to a bug or bad data (#178).
// The API answers them with 503, so clients retry later and the failure is not counted as a server bug.

// node-postgres: no free connection within connectionTimeoutMillis, or the connection could not be opened.
const POOL_TIMEOUT_MESSAGES = ['timeout exceeded when trying to connect', 'Connection terminated due to connection timeout']
const NETWORK_ERROR_CODES = new Set(['ECONNREFUSED', 'ECONNRESET', 'ETIMEDOUT', 'EHOSTUNREACH', 'ENOTFOUND', 'EPIPE'])
// PostgreSQL SQLSTATE codes: statement_timeout (query_canceled), shutting down, too many connections.
const UNAVAILABLE_SQLSTATE_CODES = new Set(['57014', '57P01', '57P02', '57P03', '53300'])

export function isDatabaseUnavailableError(error) {
  if (!(error instanceof Error)) {
    return false
  }
  if (POOL_TIMEOUT_MESSAGES.includes(error.message) || error.message === 'Connection terminated unexpectedly') {
    return true
  }
  return NETWORK_ERROR_CODES.has(error.code) || UNAVAILABLE_SQLSTATE_CODES.has(error.code)
}

// PostgreSQL SQLSTATE: a unique constraint refused the row.
export const UNIQUE_VIOLATION_CODE = '23505'
