import { ApplicationError } from '../utils/applicationError.js'
import { isValidUuid, readBodyText, readQueryText } from '../utils/inputValidation.js'
import { MESSAGE_BODY_MAXIMUM_LENGTH } from '../utils/conversationValues.js'
import { validateUuidParamMiddleware } from './validateUuidParamMiddleware.js'

// Request checks for the Copilot draft endpoints (#42). Each sets request.validatedBody or validatedQuery.

export const validateDraftIdMiddleware = validateUuidParamMiddleware('draftId', 'Draft not found.')

function readDraftBodyOrError(requestBody) {
  const draftBodyText = readBodyText(requestBody, 'body').trim()
  if (draftBodyText.length === 0 || draftBodyText.length > MESSAGE_BODY_MAXIMUM_LENGTH) {
    return { error: `body is required and must be 1 to ${MESSAGE_BODY_MAXIMUM_LENGTH} characters.` }
  }
  return { body: draftBodyText }
}

// Postgres returns uuids in lower case; an id must match however the client spelled it.
function readUuidField(requestBody, fieldName) {
  const value = requestBody?.[fieldName]
  return typeof value === 'string' && isValidUuid(value) ? value.toLowerCase() : null
}

// POST /api/conversations/:id/drafts  { body }
export function validateCreateDraftMiddleware(request, _response, nextFunction) {
  const { body, error } = readDraftBodyOrError(request.body)
  if (error) {
    return nextFunction(new ApplicationError(400, error))
  }
  request.validatedBody = { body }
  return nextFunction()
}

// POST /api/drafts/:draftId/revisions  { body, baseRevisionId }
export function validateSubmitDraftRevisionMiddleware(request, _response, nextFunction) {
  const { body, error } = readDraftBodyOrError(request.body)
  if (error) {
    return nextFunction(new ApplicationError(400, error))
  }
  const baseRevisionId = readUuidField(request.body, 'baseRevisionId')
  if (!baseRevisionId) {
    return nextFunction(new ApplicationError(400, 'baseRevisionId must be the id of the revision you edited.'))
  }
  request.validatedBody = { body, baseRevisionId }
  return nextFunction()
}

// POST /api/drafts/:draftId/approve and /send-unreviewed  { revisionId }
// Only the revision id is read. Any text in the request is ignored on purpose (I-H2): the server sends the
// text it stored for that revision, so a modified client cannot swap what reaches the customer.
export function validateSendDraftRevisionMiddleware(request, _response, nextFunction) {
  const revisionId = readUuidField(request.body, 'revisionId')
  if (!revisionId) {
    return nextFunction(new ApplicationError(400, 'revisionId must be the id of the revision to send.'))
  }
  request.validatedBody = { revisionId }
  return nextFunction()
}

// GET /api/conversations/:id/drafts?mine=true
export function validateListDraftsMiddleware(request, _response, nextFunction) {
  const mineText = readQueryText(request.query, 'mine')
  if (mineText === null || (mineText !== undefined && !['true', 'false'].includes(mineText))) {
    return nextFunction(new ApplicationError(400, 'mine must be true or false.'))
  }
  request.validatedQuery = { isMineOnly: mineText === 'true' }
  return nextFunction()
}
