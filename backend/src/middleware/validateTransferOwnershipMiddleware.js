import { ValidationError } from '../shared/errors.js'
import { isValidUuid, readBodyText } from '../utils/inputValidation.js'
import { isPossiblePassword } from '../utils/passwordRules.js'

// Body: { userId, password } (#207). userId is the admin who becomes the owner; password is the owner's own.
export function validateTransferOwnershipMiddleware(request, _response, nextFunction) {
  const userId = readBodyText(request.body, 'userId').trim()
  // The password is not trimmed: leading and trailing spaces are part of it.
  const password = readBodyText(request.body, 'password')
  if (!isValidUuid(userId)) {
    return nextFunction(new ValidationError('Choose the admin who becomes the owner.'))
  }
  if (!isPossiblePassword(password)) {
    return nextFunction(new ValidationError('Enter your password to confirm.'))
  }
  request.validatedBody = { userId, password }
  return nextFunction()
}
