// Expected failures, named by what went wrong and not by how the client hears about it (#182).
// Services, repositories and middleware throw them. Two places give them a meaning:
//   - HTTP: errorHandlerMiddleware.js picks the status code. `message` is shown to the client, so keep it safe.
//   - Jobs: jobWorker.js. A ConflictError means there is nothing left to do, a NotFoundError fails for good, and
//     every other error is tried again.
// `code` is stable: compare codes or use instanceof, never the message. A programming error is a plain Error.

export class DomainError extends Error {
  constructor(code, message, options) {
    super(message, options)
    this.name = new.target.name
    this.code = code
  }
}

// Throw this from a job handler when retrying cannot succeed (bad payload, the data it needs is gone).
// The job is failed at once instead of using its remaining attempts.
export class PermanentJobError extends Error {
  constructor(message, options) {
    super(message, options)
    this.name = 'PermanentJobError'
  }
}

// The input is not acceptable, whatever the state of the data.
export class ValidationError extends DomainError {
  constructor(message, options) {
    super('validation_failed', message, options)
  }
}

// Nobody is signed in, or the credentials are wrong.
export class UnauthenticatedError extends DomainError {
  constructor(message, options) {
    super('unauthenticated', message, options)
  }
}

// Signed in, but not allowed to do this.
export class ForbiddenError extends DomainError {
  constructor(message, options) {
    super('forbidden', message, options)
  }
}

// It does not exist, or it belongs to another business (never tell which).
export class NotFoundError extends DomainError {
  constructor(message, options) {
    super('not_found', message, options)
  }
}

// The current state does not allow it: already resolved, already taken, changed by someone else.
export class ConflictError extends DomainError {
  constructor(message, options) {
    super('conflict', message, options)
  }
}

// The text breaks a blocking business rule.
export class RuleViolationError extends DomainError {
  constructor(message, options) {
    super('rule_violation', message, options)
  }
}

// Too many tries in a short time.
export class TooManyAttemptsError extends DomainError {
  constructor(message, options) {
    super('too_many_attempts', message, options)
  }
}

// Something this needs is switched off or down for now.
export class UnavailableError extends DomainError {
  constructor(message, options) {
    super('unavailable', message, options)
  }
}

// An unexpected failure with a message that says what did not happen. Always pass { cause: originalError }:
// the cause is logged, the client sees only the message.
export class OperationFailedError extends DomainError {
  constructor(message, options) {
    super('operation_failed', message, options)
  }
}
