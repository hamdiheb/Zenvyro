import { ValidationError } from '../shared/errors.js'

const MAXIMUM_SEQUENCE = 2_147_483_647

// PUT /api/conversations/:conversationId/read (#224): { lastReadSequence }, the sequenceNumber of the newest message seen.
export function validateMarkReadMiddleware(request, _response, nextFunction) {
  const lastReadSequence = request.body?.lastReadSequence
  if (!Number.isInteger(lastReadSequence) || lastReadSequence < 0 || lastReadSequence > MAXIMUM_SEQUENCE) {
    return nextFunction(new ValidationError('lastReadSequence must be the sequenceNumber of a message.'))
  }
  request.validatedBody = { lastReadSequence }
  return nextFunction()
}
