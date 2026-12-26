import { ValidationError } from '../shared/errors.js'
import { readBodyText, isValidEmail } from '../utils/inputValidation.js'
import { readEmbedOrigin, WIDGET_KEY_PATTERN } from '../utils/widgetRequestValues.js'

const VISITOR_NAME_MAXIMUM_LENGTH = 120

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

  request.validatedBody = {
    embedOrigin: readEmbedOrigin(request.body?.embedOrigin),
    widgetKey,
    visitorName: visitorName || null,
    visitorEmail: visitorEmail || null,
  }
  return nextFunction()
}
