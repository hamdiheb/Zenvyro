// SQL for webhook_endpoints and webhook_deliveries (#240). The executor is the pool or a transaction client.
const ENDPOINT_COLUMNS_SQL = 'id, url, events, is_enabled, failure_count, created_at'

export async function findWebhookEndpoints(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT ${ENDPOINT_COLUMNS_SQL} FROM webhook_endpoints WHERE business_id = $1 ORDER BY created_at, id`,
    [businessId],
  )
  return result.rows
}

// Returns the row, or undefined when the business has maximumCount endpoints already.
export async function insertWebhookEndpoint(databaseExecutor, { businessId, url, events, encryptedSecret, maximumCount }) {
  const result = await databaseExecutor.query(
    `INSERT INTO webhook_endpoints (business_id, url, events, encrypted_secret)
     SELECT $1, $2, $3, $4
     WHERE (SELECT count(*) FROM webhook_endpoints WHERE business_id = $1) < $5
     RETURNING ${ENDPOINT_COLUMNS_SQL}`,
    [businessId, url, events, encryptedSecret, maximumCount],
  )
  return result.rows[0]
}

// A field that is null stays as it is. Switching on starts the count of failures again.
export async function updateWebhookEndpoint(databaseExecutor, { businessId, webhookId, url = null, events = null, isEnabled = null }) {
  const result = await databaseExecutor.query(
    `UPDATE webhook_endpoints
     SET url = COALESCE($3, url), events = COALESCE($4, events), is_enabled = COALESCE($5, is_enabled),
         failure_count = CASE WHEN $5::boolean THEN 0 ELSE failure_count END, updated_at = now()
     WHERE business_id = $1 AND id = $2
     RETURNING ${ENDPOINT_COLUMNS_SQL}`,
    [businessId, webhookId, url, events, isEnabled],
  )
  return result.rows[0]
}

export async function deleteWebhookEndpoint(databaseExecutor, { businessId, webhookId }) {
  const result = await databaseExecutor.query('DELETE FROM webhook_endpoints WHERE business_id = $1 AND id = $2', [businessId, webhookId])
  return result.rowCount > 0
}

// One delivery for each endpoint that listens to the event, with the conversation as it is now in this transaction.
// Returns the ids of the deliveries.
export async function insertConversationDeliveries(transactionClient, { businessId, conversationId, eventType }) {
  const result = await transactionClient.query(
    `INSERT INTO webhook_deliveries (business_id, endpoint_id, event_type, data)
     SELECT endpoints.business_id, endpoints.id, $3, jsonb_build_object(
       'conversationId', conversations.id, 'customerId', conversations.customer_id,
       'status', conversations.status, 'mode', conversations.mode, 'channel', conversations.channel)
     FROM webhook_endpoints AS endpoints
     JOIN conversations ON conversations.business_id = endpoints.business_id AND conversations.id = $2
     WHERE endpoints.business_id = $1 AND endpoints.is_enabled AND $3 = ANY (endpoints.events)
     RETURNING id`,
    [businessId, conversationId, eventType],
  )
  return result.rows.map((row) => row.id)
}

// Returns the delivery's id, or null when the endpoint does not exist or is switched off.
export async function insertTestDelivery(transactionClient, { businessId, webhookId, eventType }) {
  const result = await transactionClient.query(
    `INSERT INTO webhook_deliveries (business_id, endpoint_id, event_type, data)
     SELECT business_id, id, $3, '{}'::jsonb FROM webhook_endpoints WHERE business_id = $1 AND id = $2 AND is_enabled
     RETURNING id`,
    [businessId, webhookId, eventType],
  )
  return result.rows[0]?.id ?? null
}

export async function findWebhookDeliveries(databaseExecutor, { businessId, webhookId, rowLimit }) {
  const result = await databaseExecutor.query(
    `SELECT id, event_type, status, attempt_count, response_status, error_code, last_attempt_at, created_at
     FROM webhook_deliveries
     WHERE business_id = $1 AND endpoint_id = $2
     ORDER BY created_at DESC, id DESC
     LIMIT $3`,
    [businessId, webhookId, rowLimit],
  )
  return result.rows
}

// The delivery with its endpoint while it still waits, or null.
export async function findPendingDelivery(databaseExecutor, { businessId, deliveryId }) {
  const result = await databaseExecutor.query(
    `SELECT deliveries.id, deliveries.endpoint_id, deliveries.event_type, deliveries.data, deliveries.attempt_count,
            deliveries.created_at, endpoints.url, endpoints.encrypted_secret, endpoints.is_enabled
     FROM webhook_deliveries AS deliveries
     JOIN webhook_endpoints AS endpoints ON endpoints.business_id = deliveries.business_id AND endpoints.id = deliveries.endpoint_id
     WHERE deliveries.business_id = $1 AND deliveries.id = $2 AND deliveries.status = 'pending'`,
    [businessId, deliveryId],
  )
  return result.rows[0] ?? null
}

// status: pending (another try will follow), delivered or failed. Returns whether the delivery was still waiting.
export async function recordDeliveryAttempt(databaseExecutor, { businessId, deliveryId, status, responseStatus = null, errorCode = null }) {
  const result = await databaseExecutor.query(
    `UPDATE webhook_deliveries
     SET status = $3, attempt_count = attempt_count + 1, response_status = $4, error_code = $5, last_attempt_at = now()
     WHERE business_id = $1 AND id = $2 AND status = 'pending'
     RETURNING endpoint_id`,
    [businessId, deliveryId, status, responseStatus, errorCode],
  )
  return result.rows[0]?.endpoint_id ?? null
}

// Counts deliveries given up in a row, and switches the endpoint off at maximumFailures.
export async function recordEndpointResult(databaseExecutor, { businessId, webhookId, isDelivered, maximumFailures }) {
  await databaseExecutor.query(
    isDelivered
      ? 'UPDATE webhook_endpoints SET failure_count = 0 WHERE business_id = $1 AND id = $2 AND failure_count > 0'
      : `UPDATE webhook_endpoints SET failure_count = failure_count + 1, is_enabled = is_enabled AND failure_count + 1 < $3
         WHERE business_id = $1 AND id = $2`,
    isDelivered ? [businessId, webhookId] : [businessId, webhookId, maximumFailures],
  )
}
