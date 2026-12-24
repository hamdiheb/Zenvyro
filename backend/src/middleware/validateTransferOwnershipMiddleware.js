import { ApplicationError } from '../utils/applicationError.js'
import { isValidUuid, readBodyText } from '../utils/inputValidation.js'

// bcrypt only uses the first 72 bytes; a longer value cannot be the password.
const PASSWORD_MAXIMUM_LENGTH = 72

// Body: { userId, password } (#207). userId is the admin who becomes the owner; password is the owner's own.
export function validateTransferOwnershipMiddleware(request, _response, nextFunction) {
  const userId = readBodyText(request.body, 'userId').trim()
  // The password is not trimmed: leading and trailing spaces are part of it.
  const password = readBodyText(request.body, 'password')
  if (!isValidUuid(userId)) {
    return nextFunction(new ApplicationError(400, 'Choose the admin who becomes the owner.'))
  }
  if (password.length === 0 || password.length > PASSWORD_MAXIMUM_LENGTH) {
    return nextFunction(new ApplicationError(400, 'Enter your password to confirm.'))
  }
  request.validatedBody = { userId, password }
  return nextFunction()
}
