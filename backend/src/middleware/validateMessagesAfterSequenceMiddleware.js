import { ValidationError } from '../shared/errors.js'
import { readQueryText } from '../utils/inputValidation.js'
import { readPageLimit } from '../utils/paginationCursor.js'
import { listMessagesQuery } from '../validation/inboxSchemas.js'
import { validate } from '../validation/validate.js'

const validateListMessages = validate({ query: listMessagesQuery })
const MAXIMUM_SEQUENCE_NUMBER = 2_147_483_647

function readAfterSequence(queryParameters) {
  const afterSequenceText = readQueryText(queryParameters, 'afterSequence')
  const afterSequence = Number(afterSequenceText)
  if (!afterSequenceText || !/^\d+$/.test(afterSequenceText) || afterSequence > MAXIMUM_SEQUENCE_NUMBER) {
    throw new ValidationError('afterSequence must be a whole number, 0 or more.')
  }
  return afterSequence
}

// The messages after a sequence number (#193): afterSequence is required, limit is optional.
export function validateMessagesAfterSequenceMiddleware(request, _response, nextFunction) {
  try {
    const limitText = readQueryText(request.query, 'limit')
    if (limitText === null) {
      throw new ValidationError('Each query parameter may appear only once.')
    }
    request.validatedQuery = { limit: readPageLimit(limitText), afterSequence: readAfterSequence(request.query) }
    return nextFunction()
  } catch (error) {
    return nextFunction(error)
  }
}

// The staff message list reads in one of two directions: older pages with cursor, or newer ones with afterSequence.
export function validateConversationMessagesQueryMiddleware(request, response, nextFunction) {
  if (request.query.afterSequence === undefined) {
    return validateListMessages(request, response, nextFunction)
  }
  if (request.query.cursor !== undefined) {
    return nextFunction(new ValidationError('Use cursor or afterSequence, not both.'))
  }
  return validateMessagesAfterSequenceMiddleware(request, response, nextFunction)
}
