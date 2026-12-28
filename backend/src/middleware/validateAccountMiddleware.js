import { ValidationError } from '../shared/errors.js'
import { isValidEmail, readBodyText } from '../utils/inputValidation.js'
import { findNewPasswordProblem, isPossiblePassword } from '../utils/passwordRules.js'

// Account settings (#206). Same limits as sign-up.
const NAME_MAXIMUM_LENGTH = 120
const TOKEN_MAXIMUM_LENGTH = 128
const CODE_MAXIMUM_LENGTH = 64

// Body: { name }.
export function validateUpdateNameMiddleware(request, _response, nextFunction) {
  const name = readBodyText(request.body, 'name').trim()
  if (name.length === 0) {
    return nextFunction(new ValidationError('Name is required.'))
  }
  if (name.length > NAME_MAXIMUM_LENGTH) {
    return nextFunction(new ValidationError('Name must be at most 120 characters.'))
  }
  request.validatedBody = { name }
  return nextFunction()
}

// Body: { email, password }. email is the new address; password is the current one.
export function validateEmailChangeMiddleware(request, _response, nextFunction) {
  const newEmail = readBodyText(request.body, 'email').trim().toLowerCase()
  // Passwords are not trimmed: leading and trailing spaces are part of them.
  const password = readBodyText(request.body, 'password')
  if (!isValidEmail(newEmail)) {
    return nextFunction(new ValidationError('A valid email is required.'))
  }
  if (!isPossiblePassword(password)) {
    return nextFunction(new ValidationError('Enter your current password to confirm.'))
  }
  request.validatedBody = { newEmail, password }
  return nextFunction()
}

// Body: { currentPassword, newPassword }.
export function validateChangePasswordMiddleware(request, _response, nextFunction) {
  const currentPassword = readBodyText(request.body, 'currentPassword')
  const newPassword = readBodyText(request.body, 'newPassword')
  if (!isPossiblePassword(currentPassword)) {
    return nextFunction(new ValidationError('Enter your current password.'))
  }
  const passwordProblem = findNewPasswordProblem(newPassword)
  if (passwordProblem) {
    return nextFunction(new ValidationError(passwordProblem))
  }
  request.validatedBody = { currentPassword, newPassword }
  return nextFunction()
}

// Body: { token }, from a change-of-email link.
export function validateEmailChangeTokenMiddleware(request, _response, nextFunction) {
  const token = readBodyText(request.body, 'token').trim()
  if (token.length === 0 || token.length > TOKEN_MAXIMUM_LENGTH) {
    return nextFunction(new ValidationError('A valid confirmation token is required.'))
  }
  request.validatedBody = { token }
  return nextFunction()
}

// Body: { password }, the current one, before a change to two-step sign-in (#162).
export function validateCurrentPasswordMiddleware(request, _response, nextFunction) {
  const password = readBodyText(request.body, 'password')
  if (!isPossiblePassword(password)) {
    return nextFunction(new ValidationError('Enter your current password to confirm.'))
  }
  request.validatedBody = { password }
  return nextFunction()
}

// Body: { code }, from the authenticator app.
export function validateTwoStepCodeMiddleware(request, _response, nextFunction) {
  const code = readBodyText(request.body, 'code').trim()
  if (code.length === 0 || code.length > CODE_MAXIMUM_LENGTH) {
    return nextFunction(new ValidationError('Enter the code from your authenticator app.'))
  }
  request.validatedBody = { code }
  return nextFunction()
}
