// SQL for the messages table. The executor is either the pool or a transaction client.
// Every query filters by business_id. The composite foreign keys (business_id, conversation_id) and
// (business_id, sender_customer_id or sender_user_id) guarantee in the database that a message and its
// sender belong to the same business.

// The sender is stored in one of two columns, chosen by sender type. Reads return both as one sender_id,
// so callers do not need to know about the split.
const SENDER_ID_SQL = `COALESCE(sender_customer_id, sender_user_id) AS sender_id`

// sourceDraftRevisionId is the approved draft revision this message was sent from (#42). It is unique, so one
// revision can never produce two messages (I-H6). aiRunId is the ai_runs row that wrote an AI reply (#44), also
// unique (I-A3).
//
// created_at is clock_timestamp(), not now(): every writer inserts under the conversation's row lock, so the
// time the row is written gives the true order. now() is the start of the transaction, and a transaction that
// waited for the lock would sort its message before one that was written earlier.
export async function insertMessage(
  databaseExecutor,
  {
    businessId,
    conversationId,
    senderType,
    senderId,
    body,
    clientMessageId = null,
    sourceDraftRevisionId = null,
    aiRunId = null,
  },
) {
  const senderCustomerId = senderType === 'customer' ? senderId ?? null : null
  const senderUserId = senderType === 'agent' ? senderId ?? null : null
  const result = await databaseExecutor.query(
    `INSERT INTO messages
       (business_id, conversation_id, sender_type, sender_customer_id, sender_user_id, body, client_message_id,
        source_draft_revision_id, ai_run_id, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, clock_timestamp())
     RETURNING id, conversation_id, sender_type, ${SENDER_ID_SQL}, body, sequence_number, created_at`,
    [
      businessId,
      conversationId,
      senderType,
      senderCustomerId,
      senderUserId,
      body,
      clientMessageId,
      sourceDraftRevisionId,
      aiRunId,
    ],
  )
  return result.rows[0]
}

// The message a draft revision was sent as, or undefined. Used to answer a repeated approve with the first send.
export async function findMessageBySourceDraftRevisionId(databaseExecutor, { businessId, sourceDraftRevisionId }) {
  const result = await databaseExecutor.query(
    `SELECT id, conversation_id, sender_type, ${SENDER_ID_SQL}, body, sequence_number, created_at
     FROM messages
     WHERE business_id = $1 AND source_draft_revision_id = $2`,
    [businessId, sourceDraftRevisionId],
  )
  return result.rows[0]
}

// The newest messageCount messages of a conversation, oldest first. Context for an AI review.
export async function findRecentMessagesForConversation(databaseExecutor, { businessId, conversationId, messageCount }) {
  const result = await databaseExecutor.query(
    `SELECT id, conversation_id, sender_type, ${SENDER_ID_SQL}, body, sequence_number, created_at
     FROM (
       SELECT * FROM messages
       WHERE business_id = $1 AND conversation_id = $2
       ORDER BY created_at DESC, id DESC
       LIMIT $3
     ) AS recent_messages
     ORDER BY created_at, id`,
    [businessId, conversationId, messageCount],
  )
  return result.rows
}

// The message a client already sent with this clientMessageId in this conversation, or undefined.
// Used to answer a retry with the original message instead of inserting a second one.
export async function findMessageByClientMessageId(databaseExecutor, { businessId, conversationId, clientMessageId }) {
  const result = await databaseExecutor.query(
    `SELECT id, conversation_id, sender_type, ${SENDER_ID_SQL}, body, sequence_number, created_at
     FROM messages
     WHERE business_id = $1 AND conversation_id = $2 AND client_message_id = $3`,
    [businessId, conversationId, clientMessageId],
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
    `SELECT id, conversation_id, sender_type, ${SENDER_ID_SQL}, body, sequence_number, created_at,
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

// Up to fetchCount messages written after a sequence number, oldest first (#193). Used to catch up after a dropped
// connection.
export async function findMessagesAfterSequence(
  databaseExecutor,
  { businessId, conversationId, afterSequence, fetchCount },
) {
  const result = await databaseExecutor.query(
    `SELECT id, conversation_id, sender_type, ${SENDER_ID_SQL}, body, sequence_number, created_at
     FROM messages
     WHERE business_id = $1 AND conversation_id = $2 AND sequence_number > $3
     ORDER BY sequence_number
     LIMIT $4`,
    [businessId, conversationId, afterSequence, fetchCount],
  )
  return result.rows
}
