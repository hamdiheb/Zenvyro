import { pool } from '../db/databasePool.js'
import { findAuditEvents, insertAuditEvent } from '../repositories/auditLogRepository.js'

// The workspace audit log (#211). recordAuditEvent is called inside the transaction of the action it describes, so the
// event exists exactly when the action does. details: small facts about the change, never a name, an email or a secret.
export async function recordAuditEvent(databaseExecutor, event) {
  await insertAuditEvent(databaseExecutor, event)
}

function toPublicEvent(row) {
  return {
    id: String(row.id),
    action: row.action,
    actor: row.actor_user_id ? { id: row.actor_user_id, name: row.actor_name } : null,
    targetType: row.target_type,
    targetId: row.target_id,
    details: row.details,
    createdAt: row.created_at,
  }
}

// { events, nextCursor }: nextCursor is null on the last page.
export async function listAuditEvents({ businessId, filters, limit }) {
  const rows = await findAuditEvents(pool, { businessId, ...filters, limit })
  const hasMore = rows.length > limit
  const pageRows = hasMore ? rows.slice(0, limit) : rows
  return { events: pageRows.map(toPublicEvent), nextCursor: hasMore ? String(pageRows.at(-1).id) : null }
}
