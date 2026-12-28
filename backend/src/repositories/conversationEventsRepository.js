// SQL for conversation_events: the append-only audit of conversation commands. The executor is either the pool
// or a transaction client. Write the event in the same transaction as the change it describes.
//   eventType   draft_sent, review_bypassed (#42); mode_changed, status_changed, assigned, escalated (#43).
//               csat_rated {score} (#216), by the customer.
//               action_requested, action_approved, action_rejected, action_completed {actionRequestId, kind} (#236).
//   actorType   agent, ai, system or customer. actorUserId is set for staff actors.
//   details     a small JSON object of ids and facts. No message text: the linked rows hold it.
//               #43 events: status_changed {previousStatus, newStatus}, escalated {previousStatus, escalationReason},
//               mode_changed {previousMode, newMode, reason, cancelledAiJobCount, discardedDraftIds},
//               assigned {previousAssigneeId, newAssigneeId}. Written by conversationStateService.js.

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

// Up to fetchCount events, newest first: the newest ones, or those before an event.
export async function findConversationEvents(databaseExecutor, { businessId, conversationId, beforeEventId = null, fetchCount }) {
  const result = await databaseExecutor.query(
    `SELECT id, conversation_id, event_type, actor_type, actor_user_id, details, created_at
     FROM conversation_events
     WHERE business_id = $1 AND conversation_id = $2 AND id < COALESCE($3::bigint, 9223372036854775807)
     ORDER BY id DESC
     LIMIT $4`,
    [businessId, conversationId, beforeEventId, fetchCount],
  )
  return result.rows
}
