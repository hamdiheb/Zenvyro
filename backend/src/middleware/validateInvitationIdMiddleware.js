import { ApplicationError } from '../utils/applicationError.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { INVITATION_NOT_FOUND_MESSAGE } from '../services/usersService.js'

// A malformed id can never match a row, so it reads as "not found" rather than a database error.
export function validateInvitationIdMiddleware(request, _response, nextFunction) {
  if (!isValidUuid(request.params.invitationId)) {
    return nextFunction(new ApplicationError(404, INVITATION_NOT_FOUND_MESSAGE))
  }
  return nextFunction()
}
