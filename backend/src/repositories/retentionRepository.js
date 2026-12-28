// SQL for the retention rules (#210). Every delete takes at most batchSize rows, so no statement holds locks for
// long, and returns how many rows it changed. The times come from services/retentionService.js.

async function changeRows(databaseExecutor, sql, parameters) {
  const result = await databaseExecutor.query(sql, parameters)
  return result.rowCount
}

// Tables whose rows are useless once expired. Names are never user input.
const EXPIRING_TABLES = Object.freeze([
  'sessions',
  'widget_sessions',
  'user_invitations',
  'password_reset_tokens',
  'email_verification_tokens',
  'email_change_tokens',
  'sign_in_challenges',
])

export function deleteExpiredRows(databaseExecutor, { tableName, expiredForSeconds = 0, batchSize }) {
  if (!EXPIRING_TABLES.includes(tableName)) {
    throw new Error(`${tableName} is not a table with expiring rows.`)
  }
  return changeRows(
    databaseExecutor,
    `DELETE FROM ${tableName} WHERE id IN (
       SELECT id FROM ${tableName} WHERE expires_at <= now() - make_interval(secs => $1) LIMIT $2
     )`,
    [expiredForSeconds, batchSize],
  )
}

// Empties the stored prompts and answers. The row stays: its counts are used for the AI budget and statistics.
export function purgeAiRunPayloads(databaseExecutor, { olderThanSeconds, batchSize }) {
  return changeRows(
    databaseExecutor,
    `UPDATE ai_runs SET request_payload = NULL, response_payload = NULL, payloads_purged_at = now()
     WHERE id IN (
       SELECT id FROM ai_runs
       WHERE payloads_purged_at IS NULL AND created_at < now() - make_interval(secs => $1)
       LIMIT $2
     )`,
    [olderThanSeconds, batchSize],
  )
}

// Queued and running jobs have no finished_at, so they are never touched.
export function deleteFinishedJobs(databaseExecutor, { olderThanSeconds, batchSize }) {
  return changeRows(
    databaseExecutor,
    `DELETE FROM jobs WHERE id IN (
       SELECT id FROM jobs WHERE finished_at < now() - make_interval(secs => $1) LIMIT $2
     )`,
    [olderThanSeconds, batchSize],
  )
}

// Webhook deliveries (#240), whatever became of them: the last try is about an hour after the first.
export function deleteOldWebhookDeliveries(databaseExecutor, { olderThanSeconds, batchSize }) {
  return changeRows(
    databaseExecutor,
    `DELETE FROM webhook_deliveries WHERE id IN (
       SELECT id FROM webhook_deliveries WHERE created_at < now() - make_interval(secs => $1) LIMIT $2
     )`,
    [olderThanSeconds, batchSize],
  )
}

// Resolved conversations past their business's keeping time. Locked until the transaction ends; one that somebody is
// writing in right now is skipped and comes back on the next run.
export async function lockConversationsPastRetention(databaseExecutor, { batchSize }) {
  const result = await databaseExecutor.query(
    `SELECT conversations.id, conversations.business_id, conversations.customer_id
     FROM conversations
     JOIN businesses ON businesses.id = conversations.business_id
     WHERE conversations.status = 'resolved'
       AND conversations.resolved_at < now() - make_interval(months => businesses.conversation_retention_months)
     LIMIT $1
     FOR UPDATE OF conversations SKIP LOCKED`,
    [batchSize],
  )
  return result.rows
}

// Messages, notes, drafts, events and AI runs go with the conversation (ON DELETE CASCADE).
export function deleteConversationsById(databaseExecutor, { conversationIds }) {
  return changeRows(databaseExecutor, `DELETE FROM conversations WHERE id = ANY($1::uuid[])`, [conversationIds])
}

// Deletes those of the given customers who have no conversation left. They are locked first, so a conversation that
// starts at the same moment is either seen here or waits.
export async function deleteCustomersWithoutConversations(databaseExecutor, { customerIds }) {
  await databaseExecutor.query(`SELECT id FROM customers WHERE id = ANY($1::uuid[]) ORDER BY id FOR UPDATE`, [customerIds])
  return changeRows(
    databaseExecutor,
    `DELETE FROM customers
     WHERE id = ANY($1::uuid[])
       AND NOT EXISTS (SELECT 1 FROM conversations WHERE conversations.customer_id = customers.id)`,
    [customerIds],
  )
}

// ---- The keeping time of one business ----

export async function findConversationRetentionMonths(databaseExecutor, { businessId, isLocked = false }) {
  const result = await databaseExecutor.query(
    `SELECT conversation_retention_months FROM businesses WHERE id = $1 ${isLocked ? 'FOR UPDATE' : ''}`,
    [businessId],
  )
  return result.rows[0]?.conversation_retention_months ?? null
}

export async function updateConversationRetentionMonths(databaseExecutor, { businessId, months }) {
  await databaseExecutor.query(
    `UPDATE businesses SET conversation_retention_months = $2, updated_at = now() WHERE id = $1`,
    [businessId, months],
  )
}

// How many conversations the next clean-up would delete with this keeping time.
export async function countConversationsPastRetention(databaseExecutor, { businessId, months }) {
  const result = await databaseExecutor.query(
    `SELECT count(*)::int AS conversation_count FROM conversations
     WHERE business_id = $1 AND status = 'resolved' AND resolved_at < now() - make_interval(months => $2)`,
    [businessId, months],
  )
  return result.rows[0].conversation_count
}
