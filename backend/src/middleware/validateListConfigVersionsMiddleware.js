import { ApplicationError } from '../utils/applicationError.js'
import { readQueryText } from '../utils/inputValidation.js'
import { readPageLimit } from '../utils/paginationCursor.js'

// Query: ?limit=. Reads into request.validatedQuery.
export function validateListConfigVersionsMiddleware(request, _response, nextFunction) {
  try {
    const limitText = readQueryText(request.query, 'limit')
    if (limitText === null) {
      return nextFunction(new ApplicationError(400, 'Each query parameter may appear only once.'))
    }
    request.validatedQuery = { limit: readPageLimit(limitText) }
    return nextFunction()
  } catch (error) {
    return nextFunction(error)
  }
}
