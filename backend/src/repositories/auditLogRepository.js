// SQL for audit_log (#211). The executor is either the pool or a transaction client.

export async function insertAuditEvent(databaseExecutor, { businessId, actorUserId = null, action, targetType = null, targetId = null, details = {} }) {
  await databaseExecutor.query(
    `INSERT INTO audit_log (business_id, actor_user_id, action, target_type, target_id, details)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [businessId, actorUserId, action, targetType, targetId, JSON.stringify(details)],
  )
}

// Newest first. filters: action (exact, or the part before the dot, for example "team"), actorUserId, from and until (dates),
// cursor (the id of the last row of the previous page). Asks for one more than limit, so the caller knows if there is a next page.
export async function findAuditEvents(databaseExecutor, { businessId, action, actorUserId, from, until, cursor, limit }) {
  const result = await databaseExecutor.query(
    `SELECT audit_log.id, audit_log.action, audit_log.actor_user_id, users.name AS actor_name, audit_log.target_type,
            audit_log.target_id, audit_log.details, audit_log.created_at
     FROM audit_log
     LEFT JOIN users ON users.business_id = audit_log.business_id AND users.id = audit_log.actor_user_id
     WHERE audit_log.business_id = $1
       AND ($2::text IS NULL OR audit_log.action = $2 OR audit_log.action LIKE $2 || '.%')
       AND ($3::uuid IS NULL OR audit_log.actor_user_id = $3)
       AND ($4::timestamptz IS NULL OR audit_log.created_at >= $4)
       AND ($5::timestamptz IS NULL OR audit_log.created_at < $5)
       AND ($6::bigint IS NULL OR audit_log.id < $6)
     ORDER BY audit_log.id DESC
     LIMIT $7`,
    [businessId, action ?? null, actorUserId ?? null, from ?? null, until ?? null, cursor ?? null, limit + 1],
  )
  return result.rows
}

export async function deleteAuditEventsOlderThan(databaseExecutor, { retentionSeconds }) {
  const result = await databaseExecutor.query(`DELETE FROM audit_log WHERE created_at < now() - make_interval(secs => $1)`, [
    retentionSeconds,
  ])
  return result.rowCount
}
