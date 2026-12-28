// SQL for action_requests (#236). The executor is the pool or a transaction client. Every query filters by business_id.

const requestColumnsSql = (source) => `
  SELECT ${source}.id, ${source}.conversation_id, ${source}.kind, ${source}.order_name, ${source}.details, ${source}.status,
         ${source}.requested_by_type, ${source}.requested_by_user_id, requester.name AS requested_by_name,
         ${source}.decided_by_user_id, decider.name AS decided_by_name, ${source}.decided_at, ${source}.decision_note,
         ${source}.completed_by_user_id, completer.name AS completed_by_name, ${source}.completed_at,
         ${source}.created_at, ${source}.created_at::text AS sort_value, customers.name AS customer_name
  FROM ${source}
  JOIN conversations ON conversations.business_id = ${source}.business_id AND conversations.id = ${source}.conversation_id
  JOIN customers ON customers.business_id = conversations.business_id AND customers.id = conversations.customer_id
  LEFT JOIN users AS requester ON requester.business_id = ${source}.business_id AND requester.id = ${source}.requested_by_user_id
  LEFT JOIN users AS decider ON decider.business_id = ${source}.business_id AND decider.id = ${source}.decided_by_user_id
  LEFT JOIN users AS completer ON completer.business_id = ${source}.business_id AND completer.id = ${source}.completed_by_user_id`

// Returns the request, or undefined when the conversation does not exist in this business. isOnlyWhenNoneOpen: also
// undefined while the conversation has a request of this kind that nobody has rejected or finished. The caller then holds
// the conversation's row lock.
export async function insertActionRequest(
  databaseExecutor,
  { businessId, conversationId, kind, orderName = null, details = null, requestedByType, requestedByUserId = null, isOnlyWhenNoneOpen = false },
) {
  const result = await databaseExecutor.query(
    `WITH created AS (
       INSERT INTO action_requests (business_id, conversation_id, kind, order_name, details, requested_by_type, requested_by_user_id)
       SELECT business_id, id, $3, $4, $5, $6, $7
       FROM conversations
       WHERE business_id = $1 AND id = $2
         AND (NOT $8::boolean OR NOT EXISTS (
           SELECT 1 FROM action_requests
           WHERE business_id = $1 AND conversation_id = $2 AND kind = $3 AND status IN ('pending', 'approved')))
       RETURNING *
     )
     ${requestColumnsSql('created')}`,
    [businessId, conversationId, kind, orderName, details, requestedByType, requestedByUserId, isOnlyWhenNoneOpen],
  )
  return result.rows[0]
}

export async function findActionRequest(databaseExecutor, { businessId, actionRequestId }) {
  const result = await databaseExecutor.query(
    `${requestColumnsSql('action_requests')} WHERE action_requests.business_id = $1 AND action_requests.id = $2`,
    [businessId, actionRequestId],
  )
  return result.rows[0]
}

// Up to fetchCount rows, newest first. status and conversationId are optional filters.
export async function findActionRequestsPage(databaseExecutor, { businessId, status, conversationId, cursor, fetchCount }) {
  const parameters = [businessId, fetchCount]
  const conditions = ['action_requests.business_id = $1']
  const addCondition = (buildSql, ...values) => {
    const placeholders = values.map((value) => `$${parameters.push(value)}`)
    conditions.push(buildSql(...placeholders))
  }
  if (status) {
    addCondition((placeholder) => `action_requests.status = ${placeholder}`, status)
  }
  if (conversationId) {
    addCondition((placeholder) => `action_requests.conversation_id = ${placeholder}`, conversationId)
  }
  if (cursor) {
    addCondition(
      (sortValue, id) => `(action_requests.created_at, action_requests.id) < (${sortValue}::timestamptz, ${id}::uuid)`,
      cursor.sortValue,
      cursor.id,
    )
  }
  const result = await databaseExecutor.query(
    `${requestColumnsSql('action_requests')}
     WHERE ${conditions.join(' AND ')}
     ORDER BY action_requests.created_at DESC, action_requests.id DESC
     LIMIT $2`,
    parameters,
  )
  return result.rows
}

// Both return whether the request was in the state this step starts from, so two people cannot both decide.
export async function decideActionRequest(databaseExecutor, { businessId, actionRequestId, status, userId, note }) {
  const result = await databaseExecutor.query(
    `UPDATE action_requests SET status = $3, decided_by_user_id = $4, decided_at = now(), decision_note = $5
     WHERE business_id = $1 AND id = $2 AND status = 'pending'`,
    [businessId, actionRequestId, status, userId, note],
  )
  return result.rowCount > 0
}

export async function completeActionRequest(databaseExecutor, { businessId, actionRequestId, userId }) {
  const result = await databaseExecutor.query(
    `UPDATE action_requests SET status = 'completed', completed_by_user_id = $3, completed_at = now()
     WHERE business_id = $1 AND id = $2 AND status = 'approved'`,
    [businessId, actionRequestId, userId],
  )
  return result.rowCount > 0
}
