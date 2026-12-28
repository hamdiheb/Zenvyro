import { ValidationError } from '../shared/errors.js'
import { readQueryText } from '../utils/inputValidation.js'
import { decodePaginationCursor, readPageLimit } from '../utils/paginationCursor.js'

const SEARCH_MINIMUM_LENGTH = 2
const SEARCH_MAXIMUM_LENGTH = 100

// Reads search, limit and cursor from the query string into request.validatedQuery (#231).
export function validateListCustomersMiddleware(request, _response, nextFunction) {
  try {
    const search = readQueryText(request.query, 'search')
    const limitText = readQueryText(request.query, 'limit')
    const cursorText = readQueryText(request.query, 'cursor')
    if ([search, limitText, cursorText].includes(null)) {
      throw new ValidationError('Each query parameter may appear only once.')
    }
    if (search && (search.length < SEARCH_MINIMUM_LENGTH || search.length > SEARCH_MAXIMUM_LENGTH)) {
      throw new ValidationError(`search must be ${SEARCH_MINIMUM_LENGTH} to ${SEARCH_MAXIMUM_LENGTH} characters.`)
    }
    request.validatedQuery = {
      search: search || null,
      limit: readPageLimit(limitText),
      cursor: cursorText ? decodePaginationCursor(cursorText) : null,
    }
    return nextFunction()
  } catch (error) {
    return nextFunction(error)
  }
}
