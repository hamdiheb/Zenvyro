// SQL for the emails with a reply to a visitor who has left (#228). The executor is the pool or a transaction client.

// Whether a reply in this conversation may be emailed at all: the business switched it on and the customer left an
// address. Checked when the reply is sent, so most replies add no job.
export async function canEmailReplies(databaseExecutor, { businessId, conversationId }) {
  const result = await databaseExecutor.query(
    `SELECT 1
     FROM conversations
     JOIN customers ON customers.id = conversations.customer_id AND customers.business_id = conversations.business_id
     JOIN widget_settings ON widget_settings.business_id = conversations.business_id
     WHERE conversations.id = $2 AND conversations.business_id = $1
       AND widget_settings.email_replies AND customers.email IS NOT NULL AND customers.blocked_at IS NULL`,
    [businessId, conversationId],
  )
  return result.rowCount > 0
}

// Where to write and since when the visitor is away, or null when no email may be sent. Locks the conversation, so two
// jobs of one conversation cannot email the same reply. Without a chat session the visitor cannot come back to it.
export async function lockReplyEmailTarget(transactionClient, { businessId, conversationId }) {
  const conversationResult = await transactionClient.query(
    `SELECT id FROM conversations WHERE id = $2 AND business_id = $1 FOR UPDATE`,
    [businessId, conversationId],
  )
  if (conversationResult.rowCount === 0 || !(await canEmailReplies(transactionClient, { businessId, conversationId }))) {
    return null
  }
  const result = await transactionClient.query(
    `SELECT customers.email, businesses.name AS business_name, businesses.allowed_widget_origins,
            session.embed_origin, session.is_live
     FROM conversations
     JOIN businesses ON businesses.id = conversations.business_id AND businesses.deletion_due_at IS NULL
     JOIN customers ON customers.id = conversations.customer_id AND customers.business_id = conversations.business_id
     LEFT JOIN LATERAL (
       SELECT embed_origin, expires_at > now() AS is_live
       FROM widget_sessions
       WHERE business_id = $1 AND conversation_id = $2
       ORDER BY created_at DESC
       LIMIT 1
     ) AS session ON true
     WHERE conversations.id = $2 AND conversations.business_id = $1`,
    [businessId, conversationId],
  )
  return result.rows[0] ?? null
}

// The replies people of the team sent after the visitor was last connected, that no email covered yet, oldest first.
// The times are compared inside Postgres, which keeps the microseconds.
export async function findUnseenStaffReplies(databaseExecutor, { businessId, conversationId }) {
  const result = await databaseExecutor.query(
    `SELECT messages.body, messages.sequence_number
     FROM messages
     JOIN conversations ON conversations.id = messages.conversation_id AND conversations.business_id = messages.business_id
     WHERE messages.business_id = $1 AND messages.conversation_id = $2 AND messages.sender_type = 'agent'
       AND messages.sequence_number > conversations.replies_emailed_through
       AND messages.created_at > COALESCE(
         (SELECT max(COALESCE(last_seen_at, created_at)) FROM widget_sessions WHERE business_id = $1 AND conversation_id = $2),
         '-infinity'
       )
     ORDER BY messages.sequence_number`,
    [businessId, conversationId],
  )
  return result.rows
}

export async function markRepliesEmailed(databaseExecutor, { businessId, conversationId, throughSequence }) {
  await databaseExecutor.query(
    `UPDATE conversations SET replies_emailed_through = $3 WHERE id = $2 AND business_id = $1`,
    [businessId, conversationId, throughSequence],
  )
}
