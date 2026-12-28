import { ValidationError } from '../shared/errors.js'
import { readBodyText, isValidEmail } from '../utils/inputValidation.js'
import { isPossiblePassword } from '../utils/passwordRules.js'

const TOKEN_MAXIMUM_LENGTH = 128
const CODE_MAXIMUM_LENGTH = 64

export function validateSignInMiddleware(request, _response, nextFunction) {
  const signInFields = {
    email: readBodyText(request.body, 'email').trim().toLowerCase(),
    password: readBodyText(request.body, 'password'),
  }

  if (!isValidEmail(signInFields.email)) {
    return nextFunction(new ValidationError('A valid email is required.'))
  }
  if (signInFields.password.length === 0) {
    return nextFunction(new ValidationError('Password is required.'))
  }
  if (!isPossiblePassword(signInFields.password)) {
    return nextFunction(new ValidationError('Password must be at most 72 characters.'))
  }

  request.validatedBody = signInFields
  return nextFunction()
}

// Body: { challengeToken, code }, the second step (#162). code is from the authenticator app, or a recovery code.
export function validateSignInCodeMiddleware(request, _response, nextFunction) {
  const challengeToken = readBodyText(request.body, 'challengeToken').trim()
  const code = readBodyText(request.body, 'code').trim()
  if (challengeToken.length === 0 || challengeToken.length > TOKEN_MAXIMUM_LENGTH) {
    return nextFunction(new ValidationError('Please sign in again.'))
  }
  if (code.length === 0 || code.length > CODE_MAXIMUM_LENGTH) {
    return nextFunction(new ValidationError('Enter the code from your authenticator app, or a recovery code.'))
  }
  request.validatedBody = { challengeToken, code }
  return nextFunction()
}
