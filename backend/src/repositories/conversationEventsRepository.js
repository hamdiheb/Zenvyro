// SQL for conversation_events: the append-only audit of conversation commands. The executor is either the pool
// or a transaction client. Write the event in the same transaction as the change it describes.
//   eventType   snake_case, for example draft_sent or review_bypassed (#42); #43 adds mode and status events.
//   actorType   agent, ai, system or customer. actorUserId is set for staff actors.
//   details     a small JSON object of ids and facts. No message text: the linked rows hold it.

export async function insertConversationEvent(
  databaseExecutor,
  { businessId, conversationId, eventType, actorType, actorUserId = null, details = {} },
) {
  const result = await databaseExecutor.query(
    `INSERT INTO conversation_events (business_id, conversation_id, event_type, actor_type, actor_user_id, details)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb)
     RETURNING id`,
    [businessId, conversationId, eventType, actorType, actorUserId, JSON.stringify(details)],
  )
  return result.rows[0].id
}

export async function findConversationEvents(databaseExecutor, { businessId, conversationId }) {
  const result = await databaseExecutor.query(
    `SELECT id, conversation_id, event_type, actor_type, actor_user_id, details, created_at
     FROM conversation_events
     WHERE business_id = $1 AND conversation_id = $2
     ORDER BY created_at, id`,
    [businessId, conversationId],
  )
  return result.rows
}
