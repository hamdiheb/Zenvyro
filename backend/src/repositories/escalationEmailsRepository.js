// SQL for the emails about customers who wait for a person (#224). The executor is either the pool or a transaction client.

// True while the conversation is a person's to answer and no staff member has done anything with it since the job was
// created. Every takeover, assignment, status change and sent reply is a conversation event. Compared inside Postgres: a
// JavaScript date would lose the microseconds, and the escalation's own event has the job's exact time.
export async function isStillWaitingForPerson(databaseExecutor, { businessId, conversationId, jobId }) {
  const result = await databaseExecutor.query(
    `SELECT 1
     FROM conversations
     WHERE id = $2 AND business_id = $1 AND mode = 'human' AND status <> 'resolved'
       AND NOT EXISTS (
         SELECT 1 FROM conversation_events
         WHERE conversation_events.business_id = $1 AND conversation_events.conversation_id = $2
           AND conversation_events.actor_type = 'agent'
           AND conversation_events.created_at > (SELECT jobs.created_at FROM jobs WHERE jobs.id = $3)
       )`,
    [businessId, conversationId, jobId],
  )
  return result.rowCount > 0
}

// The addresses to write to now: the assignee, or everyone when nobody is assigned or the assignment was automatic (#230:
// that person has not reacted, and nobody chose them), who wants these emails, confirmed
// their address and got none in the last pauseMinutes. Marks them as written to.
export async function claimEscalationEmailRecipients(transactionClient, { businessId, conversationId, actorUserId, pauseMinutes }) {
  const result = await transactionClient.query(
    `UPDATE users
     SET escalation_email_sent_at = now()
     FROM conversations
     WHERE conversations.id = $2 AND conversations.business_id = $1
       AND users.business_id = $1
       AND (conversations.assigned_agent_id IS NULL OR users.id = conversations.assigned_agent_id OR 'system' = (
         SELECT conversation_events.actor_type
         FROM conversation_events
         WHERE conversation_events.business_id = $1 AND conversation_events.conversation_id = $2
           AND conversation_events.event_type = 'assigned'
         ORDER BY conversation_events.id DESC
         LIMIT 1
       ))
       AND users.id IS DISTINCT FROM $3::uuid
       AND users.deactivated_at IS NULL
       AND users.email_verified_at IS NOT NULL
       AND COALESCE(users.notify_by_email, users.role IN ('owner', 'admin'))
       AND (users.escalation_email_sent_at IS NULL
         OR users.escalation_email_sent_at <= now() - make_interval(mins => $4))
     RETURNING users.email`,
    [businessId, conversationId, actorUserId, pauseMinutes],
  )
  return result.rows.map((row) => row.email)
}
