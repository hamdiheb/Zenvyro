import { ApplicationError } from '../utils/applicationError.js'
import { readBodyText } from '../utils/inputValidation.js'
import {
  CANNED_RESPONSE_BODY_MAXIMUM_LENGTH,
  CANNED_RESPONSE_SHORTCUT_PATTERN,
  normalizeShortcutText,
} from '../utils/cannedResponseValues.js'

// Create needs both fields. Update takes one or both, and leaves an absent field unchanged.
function buildCannedResponseValidator({ isUpdate }) {
  return function validateCannedResponse(request, _response, nextFunction) {
    const hasShortcutText = request.body?.shortcutText !== undefined
    const hasBody = request.body?.body !== undefined
    if (isUpdate && !hasShortcutText && !hasBody) {
      return nextFunction(new ApplicationError(400, 'Send shortcutText, body, or both.'))
    }

    const validatedBody = {}
    if (hasShortcutText || !isUpdate) {
      const shortcutText = normalizeShortcutText(readBodyText(request.body, 'shortcutText'))
      if (!CANNED_RESPONSE_SHORTCUT_PATTERN.test(shortcutText)) {
        return nextFunction(
          new ApplicationError(400, 'shortcutText must be 1 to 40 letters, numbers, hyphens or underscores, without spaces.'),
        )
      }
      validatedBody.shortcutText = shortcutText
    }
    if (hasBody || !isUpdate) {
      const body = readBodyText(request.body, 'body').trim()
      if (body.length === 0 || body.length > CANNED_RESPONSE_BODY_MAXIMUM_LENGTH) {
        return nextFunction(
          new ApplicationError(400, `body is required and must be 1 to ${CANNED_RESPONSE_BODY_MAXIMUM_LENGTH} characters.`),
        )
      }
      validatedBody.body = body
    }
    request.validatedBody = validatedBody
    return nextFunction()
  }
}

export const validateCreateCannedResponseMiddleware = buildCannedResponseValidator({ isUpdate: false })
export const validateUpdateCannedResponseMiddleware = buildCannedResponseValidator({ isUpdate: true })
