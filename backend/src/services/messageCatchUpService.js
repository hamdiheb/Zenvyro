import { pool } from '../db/databasePool.js'
import { findMessagesAfterSequence } from '../repositories/messagesRepository.js'

// The messages written after the last one a client has (#193), oldest first. The inbox and the widget call this
// after a dropped connection. nextAfterSequence is where to continue, or null when there is nothing more.
// The caller has already checked that the conversation may be read. toView is the staff or the visitor view.
export async function listMessagesAfterSequence({ businessId, conversationId, afterSequence, limit, toView }) {
  const messageRows = await findMessagesAfterSequence(pool, {
    businessId,
    conversationId,
    afterSequence,
    fetchCount: limit + 1,
  })
  const pageRows = messageRows.slice(0, limit)
  return {
    messages: pageRows.map(toView),
    nextAfterSequence: messageRows.length > limit ? pageRows[pageRows.length - 1].sequence_number : null,
  }
}
