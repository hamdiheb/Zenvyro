import { ApplicationError } from '../utils/applicationError.js'
import { isValidUuid, readBodyText } from '../utils/inputValidation.js'
import { MESSAGE_BODY_MAXIMUM_LENGTH } from '../utils/conversationValues.js'

// clientMessageId is optional. When sent, it must be a UUID the client made for this message and reuses
// on every retry, so the server can answer a retry with the first message instead of saving it twice.
export function validatePostMessageMiddleware(request, _response, nextFunction) {
  const messageBodyText = readBodyText(request.body, 'body').trim()

  if (messageBodyText.length === 0 || messageBodyText.length > MESSAGE_BODY_MAXIMUM_LENGTH) {
    return nextFunction(
      new ApplicationError(400, `body is required and must be 1 to ${MESSAGE_BODY_MAXIMUM_LENGTH} characters.`),
    )
  }

  const rawClientMessageId = request.body?.clientMessageId
  let clientMessageId = null
  if (rawClientMessageId !== undefined && rawClientMessageId !== null) {
    if (typeof rawClientMessageId !== 'string' || !isValidUuid(rawClientMessageId)) {
      return nextFunction(new ApplicationError(400, 'clientMessageId must be a UUID.'))
    }
    // Postgres stores uuids in lower case; the same id must match however the client spelled it.
    clientMessageId = rawClientMessageId.toLowerCase()
  }

  request.validatedBody = { body: messageBodyText, clientMessageId }
  return nextFunction()
}
