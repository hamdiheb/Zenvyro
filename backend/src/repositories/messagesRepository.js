// SQL for the messages table. The executor is either the pool or a transaction client.
// Every query filters by business_id. The composite foreign key (business_id, conversation_id) also
// guarantees in the database that a message belongs to a conversation of the same business.

export async function insertMessage(databaseExecutor, { businessId, conversationId, senderType, senderId, body }) {
  const result = await databaseExecutor.query(
    `INSERT INTO messages (business_id, conversation_id, sender_type, sender_id, body)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, conversation_id, sender_type, sender_id, body, created_at`,
    [businessId, conversationId, senderType, senderId ?? null, body],
  )
  return result.rows[0]
}

// Returns up to fetchCount rows, newest first. sort_value is created_at as Postgres text, used as the cursor.
export async function findMessagesPageForConversation(
  databaseExecutor,
  { businessId, conversationId, cursor, fetchCount },
) {
  const parameters = [businessId, conversationId]
  let cursorCondition = ''
  if (cursor) {
    parameters.push(cursor.sortValue, cursor.id)
    cursorCondition = `AND (created_at, id) < ($3::timestamptz, $4::uuid)`
  }
  parameters.push(fetchCount)

  const result = await databaseExecutor.query(
    `SELECT id, conversation_id, sender_type, sender_id, body, created_at,
            created_at::text AS sort_value
     FROM messages
     WHERE business_id = $1 AND conversation_id = $2
     ${cursorCondition}
     ORDER BY created_at DESC, id DESC
     LIMIT $${parameters.length}`,
    parameters,
  )
  return result.rows
}
