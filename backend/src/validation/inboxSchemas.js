import { z } from 'zod'
import {
  CANNED_RESPONSE_BODY_MAXIMUM_LENGTH,
  CANNED_RESPONSE_SHORTCUT_PATTERN,
  normalizeShortcutText,
} from '../utils/cannedResponseValues.js'
import { INTERNAL_NOTE_BODY_MAXIMUM_LENGTH, MESSAGE_BODY_MAXIMUM_LENGTH } from '../utils/conversationValues.js'
import { DEFAULT_LABEL_COLOR_HEX, LABEL_COLOR_HEX_PATTERN, LABEL_NAME_MAXIMUM_LENGTH } from '../utils/labelValues.js'
import { atLeastOneOf, optionalText, pageCursor, pageLimit, queryText, requiredText, text, uuid } from './fields.js'

// Labels, saved replies, messages and notes: what staff do in the inbox.

const labelName = requiredText('name', LABEL_NAME_MAXIMUM_LENGTH)
const colorHex = text.refine((value) => LABEL_COLOR_HEX_PATTERN.test(value), { error: 'colorHex must be a hex colour such as #4a6cf7.' })
export const createLabelBody = z.object({
  name: labelName,
  colorHex: colorHex.or(z.undefined()).default(DEFAULT_LABEL_COLOR_HEX),
})
export const updateLabelBody = atLeastOneOf({ name: labelName, colorHex }, 'Send name, colorHex, or both.')

const MAXIMUM_LABELS_PER_CONVERSATION = 20
const LABELS_ERROR = `labelIds must be an array of up to ${MAXIMUM_LABELS_PER_CONVERSATION} label ids.`
// Replaces the conversation's whole label set. An empty array removes every label.
export const setConversationLabelsBody = z.object({
  labelIds: z
    .array(uuid('Every labelIds entry must be a valid id.'), { error: LABELS_ERROR })
    .max(MAXIMUM_LABELS_PER_CONVERSATION, { error: LABELS_ERROR })
    .transform((ids) => [...new Set(ids)]),
})

const shortcutText = text.transform(normalizeShortcutText).refine((value) => CANNED_RESPONSE_SHORTCUT_PATTERN.test(value), {
  error: 'shortcutText must be 1 to 40 letters, numbers, hyphens or underscores, without spaces.',
})
const cannedResponseText = requiredText('body', CANNED_RESPONSE_BODY_MAXIMUM_LENGTH)
export const createCannedResponseBody = z.object({ shortcutText, body: cannedResponseText })
export const updateCannedResponseBody = atLeastOneOf({ shortcutText, body: cannedResponseText }, 'Send shortcutText, body, or both.')

export const internalNoteBody = z.object({ body: requiredText('body', INTERNAL_NOTE_BODY_MAXIMUM_LENGTH) })

const MESSAGE_ID_ERROR = 'clientMessageId must be a UUID.'
// clientMessageId is optional: a UUID the client made for this message and sends again on every retry, so the server
// answers a retry with the first message. Postgres stores uuids in lower case, so the id must match however it is spelled.
export const postMessageBody = z.object({
  body: requiredText('body', MESSAGE_BODY_MAXIMUM_LENGTH),
  clientMessageId: uuid(MESSAGE_ID_ERROR)
    .nullish()
    .transform((value) => value?.toLowerCase() ?? null),
})

const SEQUENCE_ERROR = 'lastReadSequence must be the sequenceNumber of a message.'
// PUT /api/conversations/:conversationId/read (#224): the sequenceNumber of the newest message seen.
export const markReadBody = z.object({
  lastReadSequence: z.int32({ error: SEQUENCE_ERROR }).min(0, { error: SEQUENCE_ERROR }),
})

// The message history and the internal notes.
export const listMessagesQuery = z.object({ limit: pageLimit, cursor: pageCursor })
// The cursor of the events is the id of the oldest event already shown.
export const listEventsQuery = z
  .object({ cursor: queryText((value) => /^\d{1,18}$/.test(value), 'Cursor is not valid.'), limit: pageLimit })
  .transform(({ cursor, limit }) => ({ limit, beforeEventId: cursor }))

const SEARCH_MINIMUM_LENGTH = 2
const SEARCH_MAXIMUM_LENGTH = 100
export const listCustomersQuery = z.object({
  search: queryText(
    (value) => value.length >= SEARCH_MINIMUM_LENGTH && value.length <= SEARCH_MAXIMUM_LENGTH,
    `search must be ${SEARCH_MINIMUM_LENGTH} to ${SEARCH_MAXIMUM_LENGTH} characters.`,
  ),
  limit: pageLimit,
  cursor: pageCursor,
})

const RATING_ERROR = 'score must be a whole number from 1 to 5.'
// Matches the CHECK on conversations.csat_comment.
const RATING_COMMENT_MAXIMUM_LENGTH = 1000
// POST /api/widget/rating (#216).
export const widgetRatingBody = z.object({
  score: z.int({ error: RATING_ERROR }).min(1, { error: RATING_ERROR }).max(5, { error: RATING_ERROR }),
  comment: optionalText('comment', RATING_COMMENT_MAXIMUM_LENGTH),
})
