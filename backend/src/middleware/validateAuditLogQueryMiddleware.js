import { ValidationError } from '../shared/errors.js'
import { isValidUuid, readQueryText } from '../utils/inputValidation.js'

const DEFAULT_LIMIT = 50
const MAXIMUM_LIMIT = 100
const ACTION_PATTERN = /^[a-z_]+(\.[a-z_]+)?$/

function readDate(queryParameters, name) {
  const text = readQueryText(queryParameters, name)
  if (text === undefined || text === '') {
    return undefined
  }
  const date = text === null ? new Date(Number.NaN) : new Date(text)
  if (Number.isNaN(date.getTime())) {
    throw new ValidationError(`${name} must be a date.`)
  }
  return date.toISOString()
}

// GET /api/audit-log?action=&actorUserId=&from=&to=&cursor=&limit=
export function validateAuditLogQueryMiddleware(request, _response, nextFunction) {
  try {
    const query = request.query
    const action = readQueryText(query, 'action')
    if (action !== undefined && action !== '' && (action === null || !ACTION_PATTERN.test(action))) {
      throw new ValidationError('action must look like team or team.role_changed.')
    }
    const actorUserId = readQueryText(query, 'actorUserId')
    if (actorUserId !== undefined && actorUserId !== '' && (actorUserId === null || !isValidUuid(actorUserId))) {
      throw new ValidationError('actorUserId must be an id.')
    }
    const cursor = readQueryText(query, 'cursor')
    if (cursor !== undefined && cursor !== '' && (cursor === null || !/^\d{1,18}$/.test(cursor))) {
      throw new ValidationError('cursor is not valid.')
    }
    const limitText = readQueryText(query, 'limit')
    const limit = limitText ? Number(limitText) : DEFAULT_LIMIT
    if (!Number.isInteger(limit) || limit < 1 || limit > MAXIMUM_LIMIT) {
      throw new ValidationError(`limit must be a whole number from 1 to ${MAXIMUM_LIMIT}.`)
    }
    request.validatedQuery = {
      filters: {
        action: action || undefined,
        actorUserId: actorUserId || undefined,
        from: readDate(query, 'from'),
        until: readDate(query, 'to'),
        cursor: cursor || undefined,
      },
      limit,
    }
  } catch (error) {
    return nextFunction(error)
  }
  return nextFunction()
}
