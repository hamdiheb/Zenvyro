// SQL for conversation_reads: which messages each staff member has seen (#224). The executor is either the pool or a
// transaction client.

// Customer messages this person has not seen, per conversation that a person answers and that is not resolved. While the AI
// answers nothing is unread: it all is once the AI hands over. Conversations without any are left out.
export async function countUnreadMessages(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `SELECT conversations.id AS conversation_id, count(*)::int AS unread_count
     FROM users
     JOIN conversations ON conversations.business_id = users.business_id
       AND conversations.mode = 'human'
       AND conversations.status <> 'resolved'
       AND conversations.last_message_at > users.unread_since
     LEFT JOIN conversation_reads ON conversation_reads.user_id = users.id
       AND conversation_reads.conversation_id = conversations.id
     JOIN messages ON messages.conversation_id = conversations.id
       AND messages.sender_type = 'customer'
       AND messages.created_at > users.unread_since
       AND messages.sequence_number > COALESCE(conversation_reads.last_read_sequence, 0)
     WHERE users.id = $2 AND users.business_id = $1
     GROUP BY conversations.id`,
    [businessId, userId],
  )
  return result.rows
}

// Remembers the newest message this person has seen. An older value than the saved one changes nothing, and a number past
// the conversation's last message counts as that message. Returns false when the conversation is not this business's.
export async function saveConversationRead(databaseExecutor, { businessId, userId, conversationId, lastReadSequence }) {
  const result = await databaseExecutor.query(
    `INSERT INTO conversation_reads (business_id, user_id, conversation_id, last_read_sequence)
     SELECT conversations.business_id, $2, conversations.id,
            LEAST($4::int, COALESCE((SELECT max(sequence_number) FROM messages WHERE messages.conversation_id = conversations.id), 0))
     FROM conversations
     WHERE conversations.id = $3 AND conversations.business_id = $1
     ON CONFLICT (user_id, conversation_id) DO UPDATE
       SET last_read_sequence = GREATEST(conversation_reads.last_read_sequence, EXCLUDED.last_read_sequence), read_at = now()`,
    [businessId, userId, conversationId, lastReadSequence],
  )
  return result.rowCount > 0
}
