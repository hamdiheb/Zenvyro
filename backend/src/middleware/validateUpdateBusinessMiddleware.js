import { ApplicationError } from '../utils/applicationError.js'
import { readBodyText } from '../utils/inputValidation.js'
import { BUSINESS_NAME_MINIMUM_LENGTH, BUSINESS_NAME_MAXIMUM_LENGTH } from '../utils/businessValues.js'
import { ALLOWED_WIDGET_ORIGINS_MAXIMUM_COUNT, normalizeWidgetOrigin } from '../utils/widgetOrigins.js'

function readName(body) {
  const name = readBodyText(body, 'name').trim()
  if (name.length < BUSINESS_NAME_MINIMUM_LENGTH || name.length > BUSINESS_NAME_MAXIMUM_LENGTH) {
    throw new ApplicationError(
      400,
      `name must be ${BUSINESS_NAME_MINIMUM_LENGTH} to ${BUSINESS_NAME_MAXIMUM_LENGTH} characters.`,
    )
  }
  return name
}

// Returns the origins normalised and without duplicates, in the order given.
function readAllowedWidgetOrigins(body) {
  const originTexts = body.allowedWidgetOrigins
  if (!Array.isArray(originTexts)) {
    throw new ApplicationError(400, 'allowedWidgetOrigins must be a list of website addresses.')
  }
  if (originTexts.length > ALLOWED_WIDGET_ORIGINS_MAXIMUM_COUNT) {
    throw new ApplicationError(400, `allowedWidgetOrigins can have at most ${ALLOWED_WIDGET_ORIGINS_MAXIMUM_COUNT} websites.`)
  }
  const normalizedOrigins = []
  for (const originText of originTexts) {
    const normalizedOrigin = normalizeWidgetOrigin(originText)
    if (!normalizedOrigin) {
      throw new ApplicationError(
        400,
        `"${String(originText).slice(0, 80)}" is not a website address. Use the form https://shop.example, without a path.`,
      )
    }
    if (!normalizedOrigins.includes(normalizedOrigin)) {
      normalizedOrigins.push(normalizedOrigin)
    }
  }
  return normalizedOrigins
}

// PATCH /api/business (#199, #202): name and/or allowedWidgetOrigins. The widget key is not editable here:
// it is replaced only through rotation, which keeps the old key working for a while.
export function validateUpdateBusinessMiddleware(request, _response, nextFunction) {
  const body = request.body ?? {}
  const hasName = body.name !== undefined
  const hasAllowedOrigins = body.allowedWidgetOrigins !== undefined
  if (!hasName && !hasAllowedOrigins) {
    return nextFunction(new ApplicationError(400, 'Send name or allowedWidgetOrigins.'))
  }
  try {
    request.validatedBody = {
      name: hasName ? readName(body) : null,
      allowedWidgetOrigins: hasAllowedOrigins ? readAllowedWidgetOrigins(body) : null,
    }
  } catch (error) {
    return nextFunction(error)
  }
  return nextFunction()
}
