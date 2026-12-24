import { ApplicationError } from '../utils/applicationError.js'
import { isValidEmail, readBodyText } from '../utils/inputValidation.js'

// Account settings (#206). Same limits as sign-up.
const NAME_MAXIMUM_LENGTH = 120
const PASSWORD_MINIMUM_LENGTH = 8
// bcrypt only uses the first 72 bytes, so longer passwords are rejected instead of silently truncated.
const PASSWORD_MAXIMUM_LENGTH = 72
const TOKEN_MAXIMUM_LENGTH = 128

function isUsableCurrentPassword(password) {
  return password.length > 0 && password.length <= PASSWORD_MAXIMUM_LENGTH
}

// Body: { name }.
export function validateUpdateNameMiddleware(request, _response, nextFunction) {
  const name = readBodyText(request.body, 'name').trim()
  if (name.length === 0) {
    return nextFunction(new ApplicationError(400, 'Name is required.'))
  }
  if (name.length > NAME_MAXIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'Name must be at most 120 characters.'))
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
    return nextFunction(new ApplicationError(400, 'A valid email is required.'))
  }
  if (!isUsableCurrentPassword(password)) {
    return nextFunction(new ApplicationError(400, 'Enter your current password to confirm.'))
  }
  request.validatedBody = { newEmail, password }
  return nextFunction()
}

// Body: { currentPassword, newPassword }.
export function validateChangePasswordMiddleware(request, _response, nextFunction) {
  const currentPassword = readBodyText(request.body, 'currentPassword')
  const newPassword = readBodyText(request.body, 'newPassword')
  if (!isUsableCurrentPassword(currentPassword)) {
    return nextFunction(new ApplicationError(400, 'Enter your current password.'))
  }
  if (newPassword.length < PASSWORD_MINIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'Password must be at least 8 characters.'))
  }
  if (newPassword.length > PASSWORD_MAXIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'Password must be at most 72 characters.'))
  }
  request.validatedBody = { currentPassword, newPassword }
  return nextFunction()
}

// Body: { token }, from a change-of-email link.
export function validateEmailChangeTokenMiddleware(request, _response, nextFunction) {
  const token = readBodyText(request.body, 'token').trim()
  if (token.length === 0 || token.length > TOKEN_MAXIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'A valid confirmation token is required.'))
  }
  request.validatedBody = { token }
  return nextFunction()
}
