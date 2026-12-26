import { ApplicationError } from '../utils/applicationError.js'
import { readQueryText } from '../utils/inputValidation.js'
import { readPageLimit } from '../utils/paginationCursor.js'
import { validateListMessagesMiddleware } from './validateListMessagesMiddleware.js'

const MAXIMUM_SEQUENCE_NUMBER = 2_147_483_647

function readAfterSequence(queryParameters) {
  const afterSequenceText = readQueryText(queryParameters, 'afterSequence')
  const afterSequence = Number(afterSequenceText)
  if (!afterSequenceText || !/^\d+$/.test(afterSequenceText) || afterSequence > MAXIMUM_SEQUENCE_NUMBER) {
    throw new ApplicationError(400, 'afterSequence must be a whole number, 0 or more.')
  }
  return afterSequence
}

// The messages after a sequence number (#193): afterSequence is required, limit is optional.
export function validateMessagesAfterSequenceMiddleware(request, _response, nextFunction) {
  try {
    const limitText = readQueryText(request.query, 'limit')
    if (limitText === null) {
      throw new ApplicationError(400, 'Each query parameter may appear only once.')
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
    return validateListMessagesMiddleware(request, response, nextFunction)
  }
  if (request.query.cursor !== undefined) {
    return nextFunction(new ApplicationError(400, 'Use cursor or afterSequence, not both.'))
  }
  return validateMessagesAfterSequenceMiddleware(request, response, nextFunction)
}
