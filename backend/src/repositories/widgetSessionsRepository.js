// SQL for the widget_sessions table. The executor is either the pool or a transaction client.
// Only token_hash (SHA-256 hex) is stored, never the raw token the widget keeps.
// customer_id and conversation_id are NULL until the visitor's first message (#167).

export async function insertWidgetSession(
  databaseExecutor,
  { businessId, visitorName, visitorEmail, visitorCountryCode, tokenHash, durationSeconds, verifiedUserId = null, visitorLanguage = null, embedOrigin = null },
) {
  const result = await databaseExecutor.query(
    `INSERT INTO widget_sessions
       (business_id, visitor_name, visitor_email, visitor_country_code, token_hash, expires_at, external_user_id, is_identity_verified, visitor_language, embed_origin)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(secs => $6), $7, $7::text IS NOT NULL, $8, $9)
     RETURNING id`,
    [businessId, visitorName, visitorEmail, visitorCountryCode, tokenHash, durationSeconds, verifiedUserId, visitorLanguage, embedOrigin],
  )
  return result.rows[0]
}

// Returns the widget visitor, with the business's display name, only while the session has not expired.
// is_blocked: a manager blocked this customer (#166); the caller refuses the request.
export async function findLiveWidgetSessionByTokenHash(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `SELECT widget_sessions.id,
            widget_sessions.business_id,
            widget_sessions.customer_id,
            widget_sessions.conversation_id,
            businesses.name AS business_name,
            customers.blocked_at IS NOT NULL AS is_blocked
     FROM widget_sessions
     JOIN businesses ON businesses.id = widget_sessions.business_id
     LEFT JOIN customers ON customers.id = widget_sessions.customer_id AND customers.business_id = widget_sessions.business_id
     WHERE widget_sessions.token_hash = $1
       AND widget_sessions.expires_at > now()
       AND businesses.deletion_due_at IS NULL`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}

// Remembers that these visitors' chats are connected now (#228): what happens after this moment they have not seen.
export async function markWidgetSessionsSeen(databaseExecutor, { widgetSessionIds }) {
  await databaseExecutor.query(`UPDATE widget_sessions SET last_seen_at = now() WHERE id = ANY ($1::uuid[])`, [widgetSessionIds])
}

// Locks the session, so two first messages sent at the same moment create one conversation, not two.
export async function lockWidgetSession(transactionClient, { businessId, widgetSessionId }) {
  const result = await transactionClient.query(
    `SELECT id, customer_id, conversation_id, visitor_name, visitor_email, visitor_country_code, external_user_id, is_identity_verified, visitor_language
     FROM widget_sessions
     WHERE id = $1 AND business_id = $2
     FOR UPDATE`,
    [widgetSessionId, businessId],
  )
  return result.rows[0] ?? null
}

// The name and email now live on the customer, so the session's copy is cleared.
export async function linkWidgetSessionToConversation(
  transactionClient,
  { businessId, widgetSessionId, customerId, conversationId },
) {
  await transactionClient.query(
    `UPDATE widget_sessions
     SET customer_id = $3, conversation_id = $4, visitor_name = NULL, visitor_email = NULL
     WHERE id = $1 AND business_id = $2`,
    [widgetSessionId, businessId, customerId, conversationId],
  )
}
