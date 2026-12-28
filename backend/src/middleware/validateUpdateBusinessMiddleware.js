import { ValidationError } from '../shared/errors.js'
import { readBodyText } from '../utils/inputValidation.js'
import { BUSINESS_NAME_MINIMUM_LENGTH, BUSINESS_NAME_MAXIMUM_LENGTH } from '../utils/businessValues.js'
import { normalizePrivacyNoticeUrl, PRIVACY_NOTICE_URL_MAXIMUM_LENGTH } from '../utils/privacyNoticeUrl.js'
import { ALLOWED_WIDGET_ORIGINS_MAXIMUM_COUNT, normalizeWidgetOrigin } from '../utils/widgetOrigins.js'

function readName(body) {
  const name = readBodyText(body, 'name').trim()
  if (name.length < BUSINESS_NAME_MINIMUM_LENGTH || name.length > BUSINESS_NAME_MAXIMUM_LENGTH) {
    throw new ValidationError(
      `name must be ${BUSINESS_NAME_MINIMUM_LENGTH} to ${BUSINESS_NAME_MAXIMUM_LENGTH} characters.`,
    )
  }
  return name
}

// Returns the origins normalised and without duplicates, in the order given.
function readAllowedWidgetOrigins(body) {
  const originTexts = body.allowedWidgetOrigins
  if (!Array.isArray(originTexts)) {
    throw new ValidationError('allowedWidgetOrigins must be a list of website addresses.')
  }
  if (originTexts.length > ALLOWED_WIDGET_ORIGINS_MAXIMUM_COUNT) {
    throw new ValidationError(`allowedWidgetOrigins can have at most ${ALLOWED_WIDGET_ORIGINS_MAXIMUM_COUNT} websites.`)
  }
  const normalizedOrigins = []
  for (const originText of originTexts) {
    const normalizedOrigin = normalizeWidgetOrigin(originText)
    if (!normalizedOrigin) {
      throw new ValidationError(
        `"${String(originText).slice(0, 80)}" is not a website address. Use the form https://shop.example, without a path.`,
      )
    }
    if (!normalizedOrigins.includes(normalizedOrigin)) {
      normalizedOrigins.push(normalizedOrigin)
    }
  }
  return normalizedOrigins
}

// Null or an empty text removes the link.
function readPrivacyNoticeUrl(body) {
  if (body.privacyNoticeUrl === null) {
    return null
  }
  const urlText = readBodyText(body, 'privacyNoticeUrl').trim()
  if (urlText === '' && typeof body.privacyNoticeUrl === 'string') {
    return null
  }
  const privacyNoticeUrl = normalizePrivacyNoticeUrl(urlText)
  if (!privacyNoticeUrl) {
    throw new ValidationError(
      `The privacy notice must be a web address that starts with https:// and has at most ${PRIVACY_NOTICE_URL_MAXIMUM_LENGTH} characters.`,
    )
  }
  return privacyNoticeUrl
}

// PATCH /api/business (#199, #202, #209): name, allowedWidgetOrigins and/or privacyNoticeUrl. The widget key is not editable here:
// it is replaced only through rotation, which keeps the old key working for a while.
export function validateUpdateBusinessMiddleware(request, _response, nextFunction) {
  const body = request.body ?? {}
  const hasName = body.name !== undefined
  const hasAllowedOrigins = body.allowedWidgetOrigins !== undefined
  const hasPrivacyNoticeUrl = body.privacyNoticeUrl !== undefined
  if (!hasName && !hasAllowedOrigins && !hasPrivacyNoticeUrl) {
    return nextFunction(new ValidationError('Send name, allowedWidgetOrigins or privacyNoticeUrl.'))
  }
  try {
    request.validatedBody = {
      name: hasName ? readName(body) : null,
      allowedWidgetOrigins: hasAllowedOrigins ? readAllowedWidgetOrigins(body) : null,
      // Undefined leaves the saved address as it is; null removes it.
      privacyNoticeUrl: hasPrivacyNoticeUrl ? readPrivacyNoticeUrl(body) : undefined,
    }
  } catch (error) {
    return nextFunction(error)
  }
  return nextFunction()
}
