import { ValidationError } from '../shared/errors.js'
import { readBodyText, isValidUuid } from '../utils/inputValidation.js'
import { CONVERSATION_STATUSES, ESCALATION_REASON_MAXIMUM_LENGTH } from '../utils/conversationValues.js'

const MODE_NOT_PATCHABLE_MESSAGE =
  'mode cannot be changed with PATCH. Use POST /api/conversations/:conversationId/takeover or /hand-to-ai.'

// Accepts status, assignedAgentId (a staff id, or null to unassign) and teamId (a team id, or null, #230). At least one must be given.
// escalationReason (optional text) is accepted only with status escalated. Whether the move is allowed is checked
// by the service, under the conversation's lock (#43). mode is refused: it has its own commands.
export function validateUpdateConversationMiddleware(request, _response, nextFunction) {
  const requestBody = request.body ?? {}
  const changes = {}

  if (requestBody.mode !== undefined) {
    return nextFunction(new ValidationError(MODE_NOT_PATCHABLE_MESSAGE))
  }

  if (requestBody.status !== undefined) {
    const statusText = readBodyText(requestBody, 'status')
    if (!CONVERSATION_STATUSES.includes(statusText)) {
      return nextFunction(new ValidationError(`status must be one of: ${CONVERSATION_STATUSES.join(', ')}.`))
    }
    changes.status = statusText
  }

  if (requestBody.escalationReason !== undefined && requestBody.escalationReason !== null) {
    if (changes.status !== 'escalated') {
      return nextFunction(new ValidationError('escalationReason can only be given with status escalated.'))
    }
    if (typeof requestBody.escalationReason !== 'string') {
      return nextFunction(new ValidationError('escalationReason must be text.'))
    }
    const reasonText = requestBody.escalationReason.trim()
    if (reasonText.length > ESCALATION_REASON_MAXIMUM_LENGTH) {
      return nextFunction(
        new ValidationError(`escalationReason must be at most ${ESCALATION_REASON_MAXIMUM_LENGTH} characters.`),
      )
    }
    changes.escalationReason = reasonText === '' ? null : reasonText
  }

  if (requestBody.assignedAgentId !== undefined) {
    if (requestBody.assignedAgentId === null) {
      changes.assignedAgentId = null
    } else if (typeof requestBody.assignedAgentId === 'string' && isValidUuid(requestBody.assignedAgentId)) {
      changes.assignedAgentId = requestBody.assignedAgentId
    } else {
      return nextFunction(new ValidationError('assignedAgentId must be a staff id or null.'))
    }
  }

  if (requestBody.teamId !== undefined) {
    if (requestBody.teamId !== null && !(typeof requestBody.teamId === 'string' && isValidUuid(requestBody.teamId))) {
      return nextFunction(new ValidationError('teamId must be a team id or null.'))
    }
    changes.teamId = requestBody.teamId
  }

  if (changes.status === undefined && changes.assignedAgentId === undefined && changes.teamId === undefined) {
    return nextFunction(new ValidationError('Give status, assignedAgentId or teamId to change.'))
  }

  request.validatedBody = changes
  return nextFunction()
}
