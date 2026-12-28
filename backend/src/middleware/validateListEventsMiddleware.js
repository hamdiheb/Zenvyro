import { ValidationError } from '../shared/errors.js'
import { readQueryText } from '../utils/inputValidation.js'
import { readPageLimit } from '../utils/paginationCursor.js'

// Reads limit and cursor for a conversation's events. The cursor is the id of the oldest event already shown.
const EVENT_ID_PATTERN = /^\d{1,18}$/

export function validateListEventsMiddleware(request, _response, nextFunction) {
  try {
    const limitText = readQueryText(request.query, 'limit')
    const cursorText = readQueryText(request.query, 'cursor')
    if (limitText === null || cursorText === null) {
      return nextFunction(new ValidationError('Each query parameter may appear only once.'))
    }
    if (cursorText && !EVENT_ID_PATTERN.test(cursorText)) {
      return nextFunction(new ValidationError('Cursor is not valid.'))
    }
    request.validatedQuery = { limit: readPageLimit(limitText), beforeEventId: cursorText || null }
    return nextFunction()
  } catch (error) {
    return nextFunction(error)
  }
}
