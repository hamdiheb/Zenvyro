import { ApplicationError } from '../utils/applicationError.js'
import { isValidUuid } from '../utils/inputValidation.js'

// Builds a middleware for a route id. A malformed id can never match a row, so it reads as "not found"
// rather than a database error.
export function validateUuidParamMiddleware(parameterName, notFoundMessage) {
  return function validateUuidParam(request, _response, nextFunction) {
    if (!isValidUuid(request.params[parameterName])) {
      return nextFunction(new ApplicationError(404, notFoundMessage))
    }
    return nextFunction()
  }
}
