import { ValidationError } from '../shared/errors.js'
import { isValidUuid, readBodyText } from '../utils/inputValidation.js'

export const TEAM_NAME_MAXIMUM_LENGTH = 60
const TEAM_MEMBERS_MAXIMUM_COUNT = 200

// Create needs a name. Update takes name, memberIds or both, and leaves an absent field unchanged (#230).
function buildTeamValidator({ isUpdate }) {
  return function validateTeam(request, _response, nextFunction) {
    const { name, memberIds } = request.body ?? {}
    if (isUpdate && name === undefined && memberIds === undefined) {
      return nextFunction(new ValidationError('Send name, memberIds, or both.'))
    }
    const validatedBody = {}
    if (name !== undefined || !isUpdate) {
      validatedBody.name = readBodyText(request.body, 'name').trim()
      if (validatedBody.name.length === 0 || validatedBody.name.length > TEAM_NAME_MAXIMUM_LENGTH) {
        return nextFunction(new ValidationError(`name is required and must be 1 to ${TEAM_NAME_MAXIMUM_LENGTH} characters.`))
      }
    }
    if (memberIds !== undefined) {
      if (!Array.isArray(memberIds) || memberIds.length > TEAM_MEMBERS_MAXIMUM_COUNT || !memberIds.every((id) => typeof id === 'string' && isValidUuid(id))) {
        return nextFunction(new ValidationError(`memberIds must be a list of up to ${TEAM_MEMBERS_MAXIMUM_COUNT} staff ids.`))
      }
      validatedBody.memberIds = [...new Set(memberIds.map((id) => id.toLowerCase()))]
    }
    request.validatedBody = validatedBody
    return nextFunction()
  }
}

export const validateCreateTeamMiddleware = buildTeamValidator({ isUpdate: false })
export const validateUpdateTeamMiddleware = buildTeamValidator({ isUpdate: true })

// PUT /api/business/routing: both fields. defaultTeamId null means everyone.
export function validateRoutingMiddleware(request, _response, nextFunction) {
  const { autoAssign, defaultTeamId } = request.body ?? {}
  if (typeof autoAssign !== 'boolean') {
    return nextFunction(new ValidationError('autoAssign must be true or false.'))
  }
  if (defaultTeamId !== null && !(typeof defaultTeamId === 'string' && isValidUuid(defaultTeamId))) {
    return nextFunction(new ValidationError('defaultTeamId must be a team id or null.'))
  }
  request.validatedBody = { autoAssign, defaultTeamId }
  return nextFunction()
}
