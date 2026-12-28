import { ValidationError } from '../shared/errors.js'

const isPlainObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

function parse(schema, input) {
  const result = schema.safeParse(isPlainObject(input) ? input : {})
  if (!result.success) {
    // The first problem, in the order of the schema's fields. Every message is written for the person who reads it.
    throw new ValidationError(result.error.issues[0].message)
  }
  return result.data
}

// Checks a request with zod schemas (#183): validate({ query, body }). What a schema returns is in request.validatedQuery
// and request.validatedBody; fields it does not know are left out. A problem answers 400.
// Ids in the path use validateUuidParamMiddleware instead: a malformed id reads as "not found".
export function validate({ query, body }) {
  return function validateRequest(request, _response, nextFunction) {
    try {
      if (query) request.validatedQuery = parse(query, request.query)
      if (body) request.validatedBody = parse(body, request.body)
      return nextFunction()
    } catch (error) {
      return nextFunction(error)
    }
  }
}
