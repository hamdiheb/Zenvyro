// SQL for canned_responses (#222). Every query filters by business_id.
const CANNED_RESPONSE_COLUMNS = 'id, shortcut_text, body, created_at, updated_at'

export async function findCannedResponsesForBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT ${CANNED_RESPONSE_COLUMNS} FROM canned_responses WHERE business_id = $1 ORDER BY shortcut_text`,
    [businessId],
  )
  return result.rows
}

export async function insertCannedResponse(databaseExecutor, { businessId, shortcutText, body }) {
  const result = await databaseExecutor.query(
    `INSERT INTO canned_responses (business_id, shortcut_text, body)
     VALUES ($1, $2, $3)
     RETURNING ${CANNED_RESPONSE_COLUMNS}`,
    [businessId, shortcutText, body],
  )
  return result.rows[0]
}

// Only the fields present in changes are updated. Returns null when the response is not in this business.
export async function updateCannedResponse(databaseExecutor, { businessId, cannedResponseId, changes }) {
  const result = await databaseExecutor.query(
    `UPDATE canned_responses
     SET shortcut_text = COALESCE($3::text, shortcut_text),
         body = COALESCE($4::text, body),
         updated_at = now()
     WHERE business_id = $1 AND id = $2
     RETURNING ${CANNED_RESPONSE_COLUMNS}`,
    [businessId, cannedResponseId, changes.shortcutText ?? null, changes.body ?? null],
  )
  return result.rows[0] ?? null
}

export async function deleteCannedResponse(databaseExecutor, { businessId, cannedResponseId }) {
  const result = await databaseExecutor.query('DELETE FROM canned_responses WHERE business_id = $1 AND id = $2', [
    businessId,
    cannedResponseId,
  ])
  return result.rowCount > 0
}
