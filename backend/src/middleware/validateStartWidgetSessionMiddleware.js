import { ApplicationError } from '../utils/applicationError.js'
import { readBodyText, isValidEmail } from '../utils/inputValidation.js'

// Widget keys are "wk_" followed by 32 lowercase hex characters (see authenticationService.js).
const WIDGET_KEY_PATTERN = /^wk_[0-9a-f]{32}$/
const VISITOR_NAME_MAXIMUM_LENGTH = 120
const EMBED_ORIGIN_MAXIMUM_LENGTH = 300

export function validateStartWidgetSessionMiddleware(request, _response, nextFunction) {
  const widgetKey = readBodyText(request.body, 'widgetKey').trim()
  if (!WIDGET_KEY_PATTERN.test(widgetKey)) {
    return nextFunction(new ApplicationError(400, 'widgetKey is required and must be a valid widget key.'))
  }

  const visitorName = readBodyText(request.body, 'name').trim()
  if (visitorName.length > VISITOR_NAME_MAXIMUM_LENGTH) {
    return nextFunction(
      new ApplicationError(400, `name must be at most ${VISITOR_NAME_MAXIMUM_LENGTH} characters.`),
    )
  }

  const visitorEmail = readBodyText(request.body, 'email').trim().toLowerCase()
  if (visitorEmail.length > 0 && !isValidEmail(visitorEmail)) {
    return nextFunction(new ApplicationError(400, 'email must be a valid email when given.'))
  }

  // The website the widget page is embedded in (#202). Absent or null: the page was opened directly (or by an
  // older widget build). Any text, even empty, means embedded; it is checked against the allowed list.
  const rawEmbedOrigin = request.body?.embedOrigin
  const embedOrigin = typeof rawEmbedOrigin === 'string' ? rawEmbedOrigin.slice(0, EMBED_ORIGIN_MAXIMUM_LENGTH) : null

  request.validatedBody = {
    embedOrigin,
    widgetKey,
    visitorName: visitorName || null,
    visitorEmail: visitorEmail || null,
  }
  return nextFunction()
}
