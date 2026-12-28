// SQL for data subject requests (#203): exporting and deleting one customer's data, deleting a workspace,
// and the audit log of all three. The executor is either the pool or a transaction client.
//
// The export reads whole rows as JSON (to_jsonb), so a column added later is exported without a change here.
// business_id is left out of every row: it is the workspace's id, not the customer's data. Secrets are left out
// too (widget_sessions.token_hash).

async function selectJsonRows(databaseExecutor, sql, parameters) {
  const result = await databaseExecutor.query(sql, parameters)
  return result.rows.map((row) => row.data)
}

// Locks the customer row until the transaction ends, so the export or deletion sees one consistent customer.
export async function lockCustomerForDataRequest(databaseExecutor, { businessId, customerId }) {
  const result = await databaseExecutor.query(
    `SELECT id, name, email, external_id, created_at, updated_at
     FROM customers
     WHERE business_id = $1 AND id = $2
     FOR UPDATE`,
    [businessId, customerId],
  )
  return result.rows[0] ?? null
}

// Everything stored about one customer: their conversations and all that hangs off them.
export async function readCustomerDataForExport(databaseExecutor, { businessId, customerId }) {
  const parameters = [businessId, customerId]
  const conversationIdsSql = `SELECT id FROM conversations WHERE business_id = $1 AND customer_id = $2`

  const conversations = await selectJsonRows(
    databaseExecutor,
    `SELECT to_jsonb(conversations) - 'business_id' AS data
     FROM conversations
     WHERE business_id = $1 AND customer_id = $2
     ORDER BY created_at, id`,
    parameters,
  )
  const messages = await selectJsonRows(
    databaseExecutor,
    `SELECT to_jsonb(messages) - 'business_id' AS data
     FROM messages
     WHERE business_id = $1 AND conversation_id IN (${conversationIdsSql})
     ORDER BY created_at, id`,
    parameters,
  )
  const internalNotes = await selectJsonRows(
    databaseExecutor,
    `SELECT to_jsonb(internal_notes) - 'business_id' AS data
     FROM internal_notes
     WHERE business_id = $1 AND conversation_id IN (${conversationIdsSql})
     ORDER BY created_at, id`,
    parameters,
  )
  const actionRequests = await selectJsonRows(
    databaseExecutor,
    `SELECT to_jsonb(action_requests) - 'business_id' AS data
     FROM action_requests
     WHERE business_id = $1 AND conversation_id IN (${conversationIdsSql})
     ORDER BY created_at, id`,
    parameters,
  )
  const conversationLabels = await selectJsonRows(
    databaseExecutor,
    `SELECT jsonb_build_object(
              'conversation_id', conversation_labels.conversation_id,
              'label', labels.name,
              'created_at', conversation_labels.created_at
            ) AS data
     FROM conversation_labels
     JOIN labels ON labels.business_id = conversation_labels.business_id AND labels.id = conversation_labels.label_id
     WHERE conversation_labels.business_id = $1 AND conversation_labels.conversation_id IN (${conversationIdsSql})
     ORDER BY conversation_labels.created_at, labels.name`,
    parameters,
  )
  const conversationEvents = await selectJsonRows(
    databaseExecutor,
    `SELECT to_jsonb(conversation_events) - 'business_id' AS data
     FROM conversation_events
     WHERE business_id = $1 AND conversation_id IN (${conversationIdsSql})
     ORDER BY created_at, id`,
    parameters,
  )
  const aiRuns = await selectJsonRows(
    databaseExecutor,
    `SELECT to_jsonb(ai_runs) - 'business_id' AS data
     FROM ai_runs
     WHERE business_id = $1 AND conversation_id IN (${conversationIdsSql})
     ORDER BY created_at, id`,
    parameters,
  )
  const messageDrafts = await selectJsonRows(
    databaseExecutor,
    `SELECT to_jsonb(message_drafts) - 'business_id' AS data
     FROM message_drafts
     WHERE business_id = $1 AND conversation_id IN (${conversationIdsSql})
     ORDER BY created_at, id`,
    parameters,
  )
  const messageDraftRevisions = await selectJsonRows(
    databaseExecutor,
    `SELECT to_jsonb(message_draft_revisions) - 'business_id' AS data
     FROM message_draft_revisions
     WHERE business_id = $1 AND draft_id IN (
       SELECT id FROM message_drafts WHERE business_id = $1 AND conversation_id IN (${conversationIdsSql})
     )
     ORDER BY created_at, id`,
    parameters,
  )
  const widgetSessions = await selectJsonRows(
    databaseExecutor,
    `SELECT jsonb_build_object(
              'id', id,
              'conversation_id', conversation_id,
              'created_at', created_at,
              'expires_at', expires_at
            ) AS data
     FROM widget_sessions
     WHERE business_id = $1 AND customer_id = $2
     ORDER BY created_at, id`,
    parameters,
  )

  return {
    conversations,
    messages,
    internalNotes,
    actionRequests,
    conversationLabels,
    conversationEvents,
    aiRuns,
    messageDrafts,
    messageDraftRevisions,
    widgetSessions,
  }
}

// How much a customer deletion removes, for the audit log.
export async function countCustomerData(databaseExecutor, { businessId, customerId }) {
  const result = await databaseExecutor.query(
    `SELECT
       (SELECT count(*)::int FROM conversations WHERE business_id = $1 AND customer_id = $2) AS conversation_count,
       (SELECT count(*)::int FROM messages
         WHERE business_id = $1
           AND conversation_id IN (SELECT id FROM conversations WHERE business_id = $1 AND customer_id = $2)
       ) AS message_count`,
    [businessId, customerId],
  )
  return result.rows[0]
}

export async function findConversationIdsForCustomer(databaseExecutor, { businessId, customerId }) {
  const result = await databaseExecutor.query(
    `SELECT id FROM conversations WHERE business_id = $1 AND customer_id = $2`,
    [businessId, customerId],
  )
  return result.rows.map((row) => row.id)
}

// Deletes the customer. The composite foreign keys cascade to their conversations and from there to messages,
// notes, action requests, labels, events, AI runs, drafts, draft revisions and widget sessions.
export async function deleteCustomer(databaseExecutor, { businessId, customerId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM customers WHERE business_id = $1 AND id = $2`,
    [businessId, customerId],
  )
  return result.rowCount
}

// ---- Workspace deletion ----

export async function scheduleBusinessDeletion(databaseExecutor, { businessId, waitSeconds }) {
  const result = await databaseExecutor.query(
    `UPDATE businesses
     SET deletion_requested_at = now(),
         deletion_due_at = now() + make_interval(secs => $2),
         updated_at = now()
     WHERE id = $1 AND deletion_due_at IS NULL
     RETURNING id, deletion_requested_at, deletion_due_at`,
    [businessId, waitSeconds],
  )
  return result.rows[0] ?? null
}

export async function cancelBusinessDeletion(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `UPDATE businesses
     SET deletion_requested_at = NULL,
         deletion_due_at = NULL,
         updated_at = now()
     WHERE id = $1 AND deletion_due_at IS NOT NULL
     RETURNING id`,
    [businessId],
  )
  return result.rowCount
}

export async function findBusinessDeletionStatus(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT id, name, deletion_requested_at, deletion_due_at FROM businesses WHERE id = $1`,
    [businessId],
  )
  return result.rows[0] ?? null
}

// The workspaces whose waiting period is over.
export async function findBusinessIdsDueForDeletion(databaseExecutor, { maximumCount }) {
  const result = await databaseExecutor.query(
    `SELECT id FROM businesses
     WHERE deletion_due_at IS NOT NULL AND deletion_due_at <= now()
     ORDER BY deletion_due_at
     LIMIT $1`,
    [maximumCount],
  )
  return result.rows.map((row) => row.id)
}

// Locks the workspace only if its deletion is still due: a cancelled one returns null.
export async function lockBusinessDueForDeletion(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT id FROM businesses
     WHERE id = $1 AND deletion_due_at IS NOT NULL AND deletion_due_at <= now()
     FOR UPDATE`,
    [businessId],
  )
  return result.rows[0] ?? null
}

export async function countBusinessData(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT
       (SELECT count(*)::int FROM users WHERE business_id = $1) AS staff_count,
       (SELECT count(*)::int FROM customers WHERE business_id = $1) AS customer_count,
       (SELECT count(*)::int FROM conversations WHERE business_id = $1) AS conversation_count,
       (SELECT count(*)::int FROM messages WHERE business_id = $1) AS message_count`,
    [businessId],
  )
  return result.rows[0]
}

// Deletes the workspace. Every table with business data references businesses with ON DELETE CASCADE.
export async function deleteBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(`DELETE FROM businesses WHERE id = $1`, [businessId])
  return result.rowCount
}

// ---- Audit log ----

export async function insertDataRequestAudit(
  databaseExecutor,
  { businessId, action, actorUserId = null, customerId = null, details = {} },
) {
  const result = await databaseExecutor.query(
    `INSERT INTO data_request_audit_log (business_id, action, actor_user_id, customer_id, details)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, business_id, action, actor_user_id, customer_id, details, created_at`,
    [businessId, action, actorUserId, customerId, details],
  )
  return result.rows[0]
}

// The newest entries of one workspace, with the staff member's name while they still exist.
export async function findDataRequestAuditForBusiness(databaseExecutor, { businessId, limit }) {
  const result = await databaseExecutor.query(
    `SELECT data_request_audit_log.id,
            data_request_audit_log.action,
            data_request_audit_log.actor_user_id,
            users.name AS actor_name,
            data_request_audit_log.customer_id,
            data_request_audit_log.details,
            data_request_audit_log.created_at
     FROM data_request_audit_log
     LEFT JOIN users
       ON users.business_id = data_request_audit_log.business_id AND users.id = data_request_audit_log.actor_user_id
     WHERE data_request_audit_log.business_id = $1
     ORDER BY data_request_audit_log.created_at DESC, data_request_audit_log.id DESC
     LIMIT $2`,
    [businessId, limit],
  )
  return result.rows
}

export async function deleteDataRequestAuditOlderThan(databaseExecutor, { retentionSeconds }) {
  const result = await databaseExecutor.query(
    `DELETE FROM data_request_audit_log WHERE created_at < now() - make_interval(secs => $1)`,
    [retentionSeconds],
  )
  return result.rowCount
}
