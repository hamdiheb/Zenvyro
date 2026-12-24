import { pool } from '../db/databasePool.js'
import { ApplicationError } from '../utils/applicationError.js'
import { encodePaginationCursor } from '../utils/paginationCursor.js'
import { findInternalNotesPage, insertInternalNote } from '../repositories/internalNotesRepository.js'
import { getConversationForBusiness } from './conversationsService.js'

// Internal notes (#221): staff write to each other about a conversation. Any staff member may add one, in every
// mode and status, resolved conversations included. A note changes nothing about the conversation: it does not
// reopen, reorder or assign it, and it never queues an AI reply.

const CONVERSATION_NOT_FOUND_MESSAGE = 'Conversation not found.'

// authorName is null when the account was deleted.
function toInternalNote(noteRow) {
  return {
    id: noteRow.id,
    conversationId: noteRow.conversation_id,
    authorUserId: noteRow.author_user_id,
    authorName: noteRow.author_name,
    body: noteRow.body,
    createdAt: noteRow.created_at,
  }
}

export async function addInternalNote({ businessId, conversationId, authorUserId, body, realtimePublisher }) {
  const noteRow = await insertInternalNote(pool, { businessId, conversationId, authorUserId, body })
  if (!noteRow) {
    throw new ApplicationError(404, CONVERSATION_NOT_FOUND_MESSAGE)
  }
  const note = toInternalNote(noteRow)
  realtimePublisher.publish([{ type: 'note.created', businessId, conversationId, note }])
  return note
}

// The newest page first; each page is in reading order (oldest first), like the message history.
export async function listInternalNotes({ businessId, conversationId, filters }) {
  await getConversationForBusiness({ businessId, conversationId })

  const noteRows = await findInternalNotesPage(pool, {
    businessId,
    conversationId,
    cursor: filters.cursor,
    fetchCount: filters.limit + 1,
  })
  const pageRowsNewestFirst = noteRows.slice(0, filters.limit)
  const oldestPageRow = pageRowsNewestFirst.at(-1)
  return {
    nextCursor:
      noteRows.length > filters.limit
        ? encodePaginationCursor({ sortValue: oldestPageRow.sort_value, id: oldestPageRow.id })
        : null,
    notes: pageRowsNewestFirst.reverse().map(toInternalNote),
  }
}
