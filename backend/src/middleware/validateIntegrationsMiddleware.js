import { ValidationError } from '../shared/errors.js'
import { readBodyText } from '../utils/inputValidation.js'
import { API_KEY_NAME_MAXIMUM_LENGTH, API_KEY_SCOPES, WEBHOOK_EVENTS, WEBHOOK_URL_MAXIMUM_LENGTH } from '../utils/integrationValues.js'

// A list with at least one of the allowed values, each once.
function readChoices(value, fieldName, allowedValues) {
  if (!Array.isArray(value) || value.length === 0 || !value.every((item) => allowedValues.includes(item))) {
    throw new ValidationError(`${fieldName} must be a list with one or more of: ${allowedValues.join(', ')}.`)
  }
  return allowedValues.filter((allowedValue) => value.includes(allowedValue))
}

function readUrl(body) {
  const url = readBodyText(body, 'url').trim()
  if (url.length === 0 || url.length > WEBHOOK_URL_MAXIMUM_LENGTH) {
    throw new ValidationError(`url is required and must be at most ${WEBHOOK_URL_MAXIMUM_LENGTH} characters.`)
  }
  return url
}

// read(body) returns the validated body or throws.
const validateBody = (read) => (request, _response, nextFunction) => {
  try {
    request.validatedBody = read(request.body ?? {})
    nextFunction()
  } catch (error) {
    nextFunction(error)
  }
}

export const validateCreateApiKeyMiddleware = validateBody((body) => {
  const name = readBodyText(body, 'name').trim()
  if (name.length === 0 || name.length > API_KEY_NAME_MAXIMUM_LENGTH) {
    throw new ValidationError(`name is required and must be 1 to ${API_KEY_NAME_MAXIMUM_LENGTH} characters.`)
  }
  return { name, scopes: readChoices(body.scopes, 'scopes', API_KEY_SCOPES) }
})

export const validateCreateWebhookMiddleware = validateBody((body) => ({
  url: readUrl(body),
  events: readChoices(body.events, 'events', WEBHOOK_EVENTS),
}))

// Any of url, events and isEnabled; an absent field stays as it is.
export const validateUpdateWebhookMiddleware = validateBody((body) => {
  const { url, events, isEnabled } = body
  if ([url, events, isEnabled].every((value) => value === undefined)) {
    throw new ValidationError('Send url, events or isEnabled.')
  }
  if (isEnabled !== undefined && typeof isEnabled !== 'boolean') {
    throw new ValidationError('isEnabled must be true or false.')
  }
  return {
    ...(url === undefined ? {} : { url: readUrl(body) }),
    ...(events === undefined ? {} : { events: readChoices(events, 'events', WEBHOOK_EVENTS) }),
    ...(isEnabled === undefined ? {} : { isEnabled }),
  }
})
