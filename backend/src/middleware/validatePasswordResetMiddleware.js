import { ApplicationError } from '../utils/applicationError.js'
import { readBodyText, isValidEmail } from '../utils/inputValidation.js'

// Reset tokens are 43 base64url characters; anything far longer is not worth hashing.
const TOKEN_MAXIMUM_LENGTH = 128
const PASSWORD_MINIMUM_LENGTH = 8
// bcrypt only uses the first 72 bytes, so longer passwords are rejected instead of silently truncated.
const PASSWORD_MAXIMUM_LENGTH = 72

// Body: { email }.
export function validateForgotPasswordMiddleware(request, _response, nextFunction) {
  const email = readBodyText(request.body, 'email').trim().toLowerCase()
  if (!isValidEmail(email)) {
    return nextFunction(new ApplicationError(400, 'A valid email is required.'))
  }
  request.validatedBody = { email }
  return nextFunction()
}

// Body: { token, password }.
export function validateResetPasswordMiddleware(request, _response, nextFunction) {
  const token = readBodyText(request.body, 'token').trim()
  // The password is not trimmed: leading and trailing spaces are part of it.
  const password = readBodyText(request.body, 'password')

  if (token.length === 0 || token.length > TOKEN_MAXIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'A valid reset token is required.'))
  }
  if (password.length < PASSWORD_MINIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'Password must be at least 8 characters.'))
  }
  if (password.length > PASSWORD_MAXIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'Password must be at most 72 characters.'))
  }
  request.validatedBody = { token, password }
  return nextFunction()
}

// Body: { token }, from a verify-email link (#205).
export function validateVerifyEmailMiddleware(request, _response, nextFunction) {
  const token = readBodyText(request.body, 'token').trim()
  if (token.length === 0 || token.length > TOKEN_MAXIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'A valid confirmation token is required.'))
  }
  request.validatedBody = { token }
  return nextFunction()
}
