import { ApplicationError } from '../utils/applicationError.js'
import {
  RULE_SEVERITIES,
  DEFAULT_RULE_SEVERITY,
  RULE_TITLE_MAXIMUM_LENGTH,
  RULE_DESCRIPTION_MAXIMUM_LENGTH,
} from '../utils/businessConfigValues.js'

// Checks each field that is present and returns the error message of the first bad one, or null.
// Fields that are absent are skipped, so the create and update validators share these checks.
function findRuleFieldError(body) {
  if (body.title !== undefined) {
    const isValid = typeof body.title === 'string' && body.title.trim().length >= 1 && body.title.trim().length <= RULE_TITLE_MAXIMUM_LENGTH
    if (!isValid) {
      return `title must be 1 to ${RULE_TITLE_MAXIMUM_LENGTH} characters.`
    }
  }
  if (body.description !== undefined) {
    const isValid =
      typeof body.description === 'string' &&
      body.description.trim().length >= 1 &&
      body.description.trim().length <= RULE_DESCRIPTION_MAXIMUM_LENGTH
    if (!isValid) {
      return `description must be 1 to ${RULE_DESCRIPTION_MAXIMUM_LENGTH} characters.`
    }
  }
  if (body.severity !== undefined && !RULE_SEVERITIES.includes(body.severity)) {
    return `severity must be one of: ${RULE_SEVERITIES.join(', ')}.`
  }
  if (body.isEnabled !== undefined && typeof body.isEnabled !== 'boolean') {
    return 'isEnabled must be true or false.'
  }
  return null
}

function readBody(request) {
  return request.body !== null && typeof request.body === 'object' && !Array.isArray(request.body) ? request.body : {}
}

// Body: { title, description, severity?, isEnabled? }
export function validateCreateBusinessRuleMiddleware(request, _response, nextFunction) {
  const body = readBody(request)
  if (body.title === undefined || body.description === undefined) {
    return nextFunction(new ApplicationError(400, 'title and description are required.'))
  }
  const fieldError = findRuleFieldError(body)
  if (fieldError) {
    return nextFunction(new ApplicationError(400, fieldError))
  }
  request.validatedBody = {
    title: body.title.trim(),
    description: body.description.trim(),
    severity: body.severity ?? DEFAULT_RULE_SEVERITY,
    isEnabled: body.isEnabled ?? true,
  }
  return nextFunction()
}

// Body: any of { title, description, severity, isEnabled }, at least one.
export function validateUpdateBusinessRuleMiddleware(request, _response, nextFunction) {
  const body = readBody(request)
  const fieldError = findRuleFieldError(body)
  if (fieldError) {
    return nextFunction(new ApplicationError(400, fieldError))
  }
  const changes = {}
  if (body.title !== undefined) changes.title = body.title.trim()
  if (body.description !== undefined) changes.description = body.description.trim()
  if (body.severity !== undefined) changes.severity = body.severity
  if (body.isEnabled !== undefined) changes.isEnabled = body.isEnabled
  if (Object.keys(changes).length === 0) {
    return nextFunction(new ApplicationError(400, 'Send at least one of: title, description, severity, isEnabled.'))
  }
  request.validatedBody = changes
  return nextFunction()
}
