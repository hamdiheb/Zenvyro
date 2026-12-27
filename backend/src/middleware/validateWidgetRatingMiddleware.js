import { ValidationError } from '../shared/errors.js'
import { readBodyText } from '../utils/inputValidation.js'

const MINIMUM_SCORE = 1
const MAXIMUM_SCORE = 5
// Matches the CHECK on conversations.csat_comment.
const RATING_COMMENT_MAXIMUM_LENGTH = 1000

// POST /api/widget/rating (#216): { score: 1 to 5, comment? }.
export function validateWidgetRatingMiddleware(request, _response, nextFunction) {
  const score = request.body?.score
  if (!Number.isInteger(score) || score < MINIMUM_SCORE || score > MAXIMUM_SCORE) {
    return nextFunction(new ValidationError(`score must be a whole number from ${MINIMUM_SCORE} to ${MAXIMUM_SCORE}.`))
  }
  const comment = readBodyText(request.body, 'comment').trim()
  if (comment.length > RATING_COMMENT_MAXIMUM_LENGTH) {
    return nextFunction(new ValidationError(`comment must be at most ${RATING_COMMENT_MAXIMUM_LENGTH} characters.`))
  }
  request.validatedBody = { score, comment: comment || null }
  return nextFunction()
}
