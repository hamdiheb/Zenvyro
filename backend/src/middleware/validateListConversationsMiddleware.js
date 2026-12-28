import { ValidationError } from '../shared/errors.js'
import { isValidUuid, readQueryText } from '../utils/inputValidation.js'
import { decodePaginationCursor, readPageLimit } from '../utils/paginationCursor.js'
import {
  CONVERSATION_STATUSES,
  CONVERSATION_MODES,
  CONVERSATION_LIST_VIEWS,
} from '../utils/conversationValues.js'

const SEARCH_MINIMUM_LENGTH = 2
const SEARCH_MAXIMUM_LENGTH = 100
// 2027-03-15T00:00:00.000Z, as Date.toISOString() writes it.
const ISO_TIME_PATTERN = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?Z$/
const REPEATED_PARAMETER_MESSAGE = 'Each query parameter may appear only once.'

function readId(text, parameterName) {
  if (text && !isValidUuid(text)) {
    throw new ValidationError(`${parameterName} must be a valid id.`)
  }
  return text || null
}

function readTime(text, parameterName) {
  if (text && (!ISO_TIME_PATTERN.test(text) || Number.isNaN(Date.parse(text)))) {
    throw new ValidationError(`${parameterName} must be a time such as 2027-03-15T00:00:00Z.`)
  }
  return text || null
}

// Reads the list filters from the query string into request.validatedQuery.
export function validateListConversationsMiddleware(request, _response, nextFunction) {
  try {
    const queryParameters = request.query
    const viewText = readQueryText(queryParameters, 'view')
    const statusText = readQueryText(queryParameters, 'status')
    const modeText = readQueryText(queryParameters, 'mode')
    const customerIdText = readQueryText(queryParameters, 'customerId')
    const searchText = readQueryText(queryParameters, 'search')
    const labelIdText = readQueryText(queryParameters, 'labelId')
    const assignedAgentIdText = readQueryText(queryParameters, 'assignedAgentId')
    const teamIdText = readQueryText(queryParameters, 'teamId')
    const activeFromText = readQueryText(queryParameters, 'activeFrom')
    const activeToText = readQueryText(queryParameters, 'activeTo')
    const limitText = readQueryText(queryParameters, 'limit')
    const cursorText = readQueryText(queryParameters, 'cursor')

    const hasRepeatedParameter = [
      viewText,
      statusText,
      modeText,
      customerIdText,
      searchText,
      labelIdText,
      assignedAgentIdText,
      teamIdText,
      activeFromText,
      activeToText,
      limitText,
      cursorText,
    ].includes(null)
    if (hasRepeatedParameter) {
      return nextFunction(new ValidationError(REPEATED_PARAMETER_MESSAGE))
    }

    const view = viewText || 'all'
    if (!CONVERSATION_LIST_VIEWS.includes(view)) {
      return nextFunction(new ValidationError(`view must be one of: ${CONVERSATION_LIST_VIEWS.join(', ')}.`))
    }
    if (statusText && !CONVERSATION_STATUSES.includes(statusText)) {
      return nextFunction(new ValidationError(`status must be one of: ${CONVERSATION_STATUSES.join(', ')}.`))
    }
    if (modeText && !CONVERSATION_MODES.includes(modeText)) {
      return nextFunction(new ValidationError(`mode must be one of: ${CONVERSATION_MODES.join(', ')}.`))
    }
    const search = searchText ?? ''
    if (search && (search.length < SEARCH_MINIMUM_LENGTH || search.length > SEARCH_MAXIMUM_LENGTH)) {
      return nextFunction(
        new ValidationError(`search must be ${SEARCH_MINIMUM_LENGTH} to ${SEARCH_MAXIMUM_LENGTH} characters.`),
      )
    }

    request.validatedQuery = {
      view,
      status: statusText || null,
      mode: modeText || null,
      customerId: readId(customerIdText, 'customerId'),
      search: search || null,
      labelId: readId(labelIdText, 'labelId'),
      assignedAgentId: readId(assignedAgentIdText, 'assignedAgentId'),
      teamId: readId(teamIdText, 'teamId'),
      activeFrom: readTime(activeFromText, 'activeFrom'),
      activeTo: readTime(activeToText, 'activeTo'),
      limit: readPageLimit(limitText),
      cursor: cursorText ? decodePaginationCursor(cursorText) : null,
    }
    return nextFunction()
  } catch (error) {
    return nextFunction(error)
  }
}
