import { ValidationError } from '../shared/errors.js'
import {
  ACTION_REQUEST_KINDS,
  ACTION_REQUEST_STATUSES,
  ACTION_REQUEST_TEXT_MAXIMUM_LENGTH,
  ORDER_NAME_MAXIMUM_LENGTH,
} from '../utils/actionRequestValues.js'
import { isValidUuid, readBodyText, readQueryText } from '../utils/inputValidation.js'
import { decodePaginationCursor, readPageLimit } from '../utils/paginationCursor.js'

function readOptionalText(body, fieldName, maximumLength) {
  const text = readBodyText(body, fieldName).trim()
  if (text.length > maximumLength) {
    throw new ValidationError(`${fieldName} must be at most ${maximumLength} characters.`)
  }
  return text || null
}

// Runs a reader and passes its error on.
const validate = (read) => (request, _response, nextFunction) => {
  try {
    read(request)
    nextFunction()
  } catch (error) {
    nextFunction(error)
  }
}

export const validateCreateActionRequestMiddleware = validate((request) => {
  const kind = readBodyText(request.body, 'kind')
  const details = readOptionalText(request.body, 'details', ACTION_REQUEST_TEXT_MAXIMUM_LENGTH)
  if (!ACTION_REQUEST_KINDS.includes(kind)) {
    throw new ValidationError(`kind must be one of: ${ACTION_REQUEST_KINDS.join(', ')}.`)
  }
  if (!details) {
    throw new ValidationError('details is required: say what should be done and why.')
  }
  request.validatedBody = { kind, details, orderName: readOptionalText(request.body, 'orderName', ORDER_NAME_MAXIMUM_LENGTH) }
})

export const validateActionDecisionMiddleware = validate((request) => {
  request.validatedBody = { note: readOptionalText(request.body, 'note', ACTION_REQUEST_TEXT_MAXIMUM_LENGTH) }
})

export const validateListActionRequestsMiddleware = validate((request) => {
  const [status, conversationId, limitText, cursorText] = ['status', 'conversationId', 'limit', 'cursor'].map((name) =>
    readQueryText(request.query, name),
  )
  if ([status, conversationId, limitText, cursorText].includes(null)) {
    throw new ValidationError('Each query parameter may appear only once.')
  }
  if (status && !ACTION_REQUEST_STATUSES.includes(status)) {
    throw new ValidationError(`status must be one of: ${ACTION_REQUEST_STATUSES.join(', ')}.`)
  }
  if (conversationId && !isValidUuid(conversationId)) {
    throw new ValidationError('conversationId must be a conversation id.')
  }
  request.validatedQuery = {
    status: status || null,
    conversationId: conversationId || null,
    limit: readPageLimit(limitText),
    cursor: cursorText ? decodePaginationCursor(cursorText) : null,
  }
})
