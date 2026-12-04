import { randomUUID } from 'node:crypto'

export const REQUEST_ID_HEADER_NAME = 'X-Request-Id'

// Letters, digits, dot, underscore and hyphen only, so an id from a proxy cannot inject text into a log line.
const SAFE_REQUEST_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/

// Gives every request an id that appears in the response header, in error logs and in 500 bodies,
// so a user can report it and we can find the matching log line.
// An id already set by a proxy or the client is kept when it is safe, so one id can follow a request end to end.
export function requestIdMiddleware(request, response, nextFunction) {
  const incomingRequestId = request.get(REQUEST_ID_HEADER_NAME)
  const requestId =
    incomingRequestId && SAFE_REQUEST_ID_PATTERN.test(incomingRequestId) ? incomingRequestId : randomUUID()

  request.requestId = requestId
  response.set(REQUEST_ID_HEADER_NAME, requestId)
  return nextFunction()
}
