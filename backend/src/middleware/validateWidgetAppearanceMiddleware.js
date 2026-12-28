import { ValidationError } from '../shared/errors.js'
import { isValidTimeZone, normalizeBusinessHours } from '../utils/businessHours.js'

const TEXT_FIELDS = [
  { name: 'greeting', label: 'The greeting', maximumLength: 300 },
  { name: 'launcherText', label: 'The launcher text', maximumLength: 40 },
  { name: 'replyTimeText', label: 'The reply time text', maximumLength: 80 },
  { name: 'offlineMessage', label: 'The offline message', maximumLength: 500 },
]
const FIELD_NAMES = [
  'brandColor', 'position', 'requireName', 'requireEmail', 'timezone', 'businessHours', 'showOnlineStatus',
  'emailReplies', 'showHelpCenter',
  ...TEXT_FIELDS.map(({ name }) => name),
]

function readOptionalText(body, { name, label, maximumLength }) {
  const value = body[name]
  if (value === null || value === undefined || (typeof value === 'string' && value.trim() === '')) {
    return null
  }
  if (typeof value !== 'string' || value.trim().length > maximumLength) {
    throw new ValidationError(`${label} must be text of at most ${maximumLength} characters.`)
  }
  return value.trim()
}

function readBoolean(body, name) {
  if (typeof body[name] !== 'boolean') {
    throw new ValidationError(`${name} must be true or false.`)
  }
  return body[name]
}

// PUT /api/business/widget-settings (#208): the whole set, but emailReplies and showHelpCenter may be left out. A text left empty or null goes back to the default.
export function validateWidgetAppearanceMiddleware(request, _response, nextFunction) {
  const body = request.body
  try {
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      throw new ValidationError('Send the widget settings as an object.')
    }
    const unknownField = Object.keys(body).find((name) => !FIELD_NAMES.includes(name))
    if (unknownField) {
      throw new ValidationError(`Unknown setting: ${unknownField.slice(0, 40)}.`)
    }
    const brandColor = typeof body.brandColor === 'string' ? body.brandColor.trim().toLowerCase() : body.brandColor
    if (brandColor !== null && brandColor !== undefined && !/^#[0-9a-f]{6}$/.test(brandColor)) {
      throw new ValidationError('The colour must look like #5b5bf6.')
    }
    if (!['left', 'right'].includes(body.position)) {
      throw new ValidationError('position must be left or right.')
    }
    const timezone = typeof body.timezone === 'string' ? body.timezone.trim() : ''
    if (!timezone || timezone.length > 64 || !isValidTimeZone(timezone)) {
      throw new ValidationError('timezone must be a time zone name such as Europe/Madrid.')
    }
    let businessHours = null
    if (body.businessHours !== null && body.businessHours !== undefined) {
      businessHours = normalizeBusinessHours(body.businessHours)
      if (!businessHours) {
        throw new ValidationError('The business hours need a day of the week each, with open and close as HH:MM and close after open.')
      }
    }
    request.validatedBody = {
      brandColor: brandColor ?? null,
      position: body.position,
      requireName: readBoolean(body, 'requireName'),
      requireEmail: readBoolean(body, 'requireEmail'),
      showOnlineStatus: readBoolean(body, 'showOnlineStatus'),
      emailReplies: body.emailReplies === undefined ? null : readBoolean(body, 'emailReplies'),
      showHelpCenter: body.showHelpCenter === undefined ? null : readBoolean(body, 'showHelpCenter'),
      timezone,
      businessHours,
      ...Object.fromEntries(TEXT_FIELDS.map((field) => [field.name, readOptionalText(body, field)])),
    }
  } catch (error) {
    return nextFunction(error)
  }
  return nextFunction()
}
