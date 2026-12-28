import { pool } from '../db/databasePool.js'
import { NotFoundError } from '../shared/errors.js'
import { countUnreadMessages, saveConversationRead } from '../repositories/conversationReadsRepository.js'
import { CONVERSATION_NOT_FOUND_MESSAGE } from '../shared/messages.js'

// Unread customer messages for one staff member (#224): { [conversationId]: count }.
export async function getUnreadCounts({ businessId, userId }) {
  const unreadRows = await countUnreadMessages(pool, { businessId, userId })
  return Object.fromEntries(unreadRows.map((row) => [row.conversation_id, row.unread_count]))
}

// The person has seen everything up to lastReadSequence. Their other tabs hear about it.
export async function markConversationRead({ businessId, userId, conversationId, lastReadSequence, realtimePublisher }) {
  const isSaved = await saveConversationRead(pool, { businessId, userId, conversationId, lastReadSequence })
  if (!isSaved) {
    throw new NotFoundError(CONVERSATION_NOT_FOUND_MESSAGE)
  }
  realtimePublisher.publish([{ type: 'conversation.read', businessId, userId, conversationId }])
}
