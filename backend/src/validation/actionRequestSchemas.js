import { z } from 'zod'
import {
  ACTION_REQUEST_KINDS,
  ACTION_REQUEST_STATUSES,
  ACTION_REQUEST_TEXT_MAXIMUM_LENGTH,
  ORDER_NAME_MAXIMUM_LENGTH,
} from '../utils/actionRequestValues.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { oneOf, optionalText, pageCursor, pageLimit, queryText } from './fields.js'

export const createActionRequestBody = z.object({
  kind: oneOf('kind', ACTION_REQUEST_KINDS),
  details: optionalText('details', ACTION_REQUEST_TEXT_MAXIMUM_LENGTH).refine((value) => value !== null, {
    error: 'details is required: say what should be done and why.',
  }),
  orderName: optionalText('orderName', ORDER_NAME_MAXIMUM_LENGTH),
})
export const actionDecisionBody = z.object({ note: optionalText('note', ACTION_REQUEST_TEXT_MAXIMUM_LENGTH) })
export const listActionRequestsQuery = z.object({
  status: queryText((value) => ACTION_REQUEST_STATUSES.includes(value), `status must be one of: ${ACTION_REQUEST_STATUSES.join(', ')}.`),
  conversationId: queryText(isValidUuid, 'conversationId must be a conversation id.'),
  limit: pageLimit,
  cursor: pageCursor,
})
