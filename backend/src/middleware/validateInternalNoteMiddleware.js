import { ApplicationError } from '../utils/applicationError.js'
import { readBodyText } from '../utils/inputValidation.js'
import { INTERNAL_NOTE_BODY_MAXIMUM_LENGTH } from '../utils/conversationValues.js'

export function validateInternalNoteMiddleware(request, _response, nextFunction) {
  const body = readBodyText(request.body, 'body').trim()
  if (body.length === 0 || body.length > INTERNAL_NOTE_BODY_MAXIMUM_LENGTH) {
    return nextFunction(
      new ApplicationError(400, `body is required and must be 1 to ${INTERNAL_NOTE_BODY_MAXIMUM_LENGTH} characters.`),
    )
  }
  request.validatedBody = { body }
  return nextFunction()
}
