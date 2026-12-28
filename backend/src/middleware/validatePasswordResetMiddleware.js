import { ValidationError } from '../shared/errors.js'
import { readBodyText, isValidEmail } from '../utils/inputValidation.js'
import { findNewPasswordProblem } from '../utils/passwordRules.js'

// Reset tokens are 43 base64url characters; anything far longer is not worth hashing.
const TOKEN_MAXIMUM_LENGTH = 128

// Body: { email }.
export function validateForgotPasswordMiddleware(request, _response, nextFunction) {
  const email = readBodyText(request.body, 'email').trim().toLowerCase()
  if (!isValidEmail(email)) {
    return nextFunction(new ValidationError('A valid email is required.'))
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
    return nextFunction(new ValidationError('A valid reset token is required.'))
  }
  const passwordProblem = findNewPasswordProblem(password)
  if (passwordProblem) {
    return nextFunction(new ValidationError(passwordProblem))
  }
  request.validatedBody = { token, password }
  return nextFunction()
}

// Body: { token }, from a verify-email link (#205).
export function validateVerifyEmailMiddleware(request, _response, nextFunction) {
  const token = readBodyText(request.body, 'token').trim()
  if (token.length === 0 || token.length > TOKEN_MAXIMUM_LENGTH) {
    return nextFunction(new ValidationError('A valid confirmation token is required.'))
  }
  request.validatedBody = { token }
  return nextFunction()
}
