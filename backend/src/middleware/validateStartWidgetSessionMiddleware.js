import { ValidationError } from '../shared/errors.js'
import { readBodyText, isValidEmail } from '../utils/inputValidation.js'
import { readEmbedOrigin, WIDGET_KEY_PATTERN } from '../utils/widgetRequestValues.js'

const VISITOR_NAME_MAXIMUM_LENGTH = 120
const USER_ID_MAXIMUM_LENGTH = 200
const USER_HASH_PATTERN = /^[0-9a-f]{64}$/

export function validateStartWidgetSessionMiddleware(request, _response, nextFunction) {
  const widgetKey = readBodyText(request.body, 'widgetKey').trim()
  if (!WIDGET_KEY_PATTERN.test(widgetKey)) {
    return nextFunction(new ValidationError('widgetKey is required and must be a valid widget key.'))
  }

  const visitorName = readBodyText(request.body, 'name').trim()
  if (visitorName.length > VISITOR_NAME_MAXIMUM_LENGTH) {
    return nextFunction(
      new ValidationError(`name must be at most ${VISITOR_NAME_MAXIMUM_LENGTH} characters.`),
    )
  }

  const visitorEmail = readBodyText(request.body, 'email').trim().toLowerCase()
  if (visitorEmail.length > 0 && !isValidEmail(visitorEmail)) {
    return nextFunction(new ValidationError('email must be a valid email when given.'))
  }

  // The website's signed id (#217). Shape only: whether the signature is right is decided with the business's secret,
  // and a wrong one is not an error. A hash that is not even hex is dropped, so it counts as no identity.
  const userId = readBodyText(request.body, 'userId').trim()
  const userHash = readBodyText(request.body, 'userHash').trim().toLowerCase()
  if (userId.length > USER_ID_MAXIMUM_LENGTH) {
    return nextFunction(new ValidationError(`userId must be at most ${USER_ID_MAXIMUM_LENGTH} characters.`))
  }

  request.validatedBody = {
    userId: userId && USER_HASH_PATTERN.test(userHash) ? userId : null,
    userHash: userId && USER_HASH_PATTERN.test(userHash) ? userHash : null,
    embedOrigin: readEmbedOrigin(request.body?.embedOrigin),
    widgetKey,
    visitorName: visitorName || null,
    visitorEmail: visitorEmail || null,
  }
  return nextFunction()
}
