// An expected, client-facing failure (bad input, wrong credentials, conflicts).
// The error handler turns it into a JSON response with this status code.
// For a 500 that wraps an unexpected failure, pass { cause: originalError } so the handler can log
// the real error and its stack while the client only sees the safe message.
export class ApplicationError extends Error {
  constructor(statusCode, message, options) {
    super(message, options)
    this.name = 'ApplicationError'
    this.statusCode = statusCode
  }
}
