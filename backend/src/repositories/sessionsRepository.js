import { environmentConfig } from '../config/environmentConfig.js'

// SQL for the sessions table. Only token_hash (SHA-256 hex) is stored, never the raw cookie value.
// A session is live until expires_at (3 days after sign-in), or until nobody used it for sessionIdleSeconds (#162).
// The executor is either the pool or a transaction client.

// userAgent is the browser's own description (#206), so the person can tell their sessions apart. Optional.
export async function insertSession(databaseExecutor, { userId, tokenHash, durationSeconds, userAgent = null }) {
  const result = await databaseExecutor.query(
    `INSERT INTO sessions (user_id, token_hash, expires_at, user_agent)
     VALUES ($1, $2, now() + make_interval(secs => $3), $4)
     RETURNING id, user_id, expires_at`,
    [userId, tokenHash, durationSeconds, userAgent],
  )
  return result.rows[0]
}

// Returns the user behind a session, with their business's name and slug, only while that session is live.
export async function findLiveSessionByTokenHash(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `SELECT sessions.id AS session_id,
            sessions.last_seen_at AS session_last_seen_at,
            users.id,
            users.business_id,
            users.name,
            users.email,
            users.role,
            users.email_verified_at,
            businesses.name AS business_name,
            businesses.slug AS business_slug,
            businesses.deletion_due_at AS business_deletion_due_at
     FROM sessions
     JOIN users ON users.id = sessions.user_id
     JOIN businesses ON businesses.id = users.business_id
     WHERE sessions.token_hash = $1
       AND sessions.expires_at > now()
       AND sessions.last_seen_at > now() - make_interval(secs => $2)
       AND users.deactivated_at IS NULL`,
    [tokenHash, environmentConfig.sessionIdleSeconds],
  )
  return result.rows[0] ?? null
}

// Ends every session of one user, for example after their role changed.
export async function deleteSessionsForUser(databaseExecutor, userId) {
  const result = await databaseExecutor.query(`DELETE FROM sessions WHERE user_id = $1`, [userId])
  return result.rowCount
}

export async function deleteSessionByTokenHash(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `DELETE FROM sessions WHERE token_hash = $1`,
    [tokenHash],
  )
  return result.rowCount
}

// ---- The signed-in person's own sessions (#206) ----

// Refreshes last_seen_at, at most once per minimumAgeSeconds, so most requests write nothing.
export async function touchSessionLastSeen(databaseExecutor, { sessionId, minimumAgeSeconds }) {
  await databaseExecutor.query(
    `UPDATE sessions SET last_seen_at = now()
     WHERE id = $1 AND last_seen_at < now() - make_interval(secs => $2)`,
    [sessionId, minimumAgeSeconds],
  )
}

// Live sessions of one user, most recently used first. No token hash: the list is shown to the person.
export async function findLiveSessionsForUser(databaseExecutor, userId) {
  const result = await databaseExecutor.query(
    `SELECT id, user_agent, created_at, last_seen_at, expires_at
     FROM sessions
     WHERE user_id = $1 AND expires_at > now() AND last_seen_at > now() - make_interval(secs => $2)
     ORDER BY last_seen_at DESC, id`,
    [userId, environmentConfig.sessionIdleSeconds],
  )
  return result.rows
}

// Ends one session of this user. Returns false when it is not theirs or already gone.
export async function deleteSessionOfUser(databaseExecutor, { userId, sessionId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM sessions WHERE id = $1 AND user_id = $2`,
    [sessionId, userId],
  )
  return result.rowCount === 1
}

// Ends every session of this user except one (the one in use). Returns the ended session ids, so their live
// sockets can be closed too.
export async function deleteOtherSessionsOfUser(databaseExecutor, { userId, keptSessionId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM sessions WHERE user_id = $1 AND id <> $2 RETURNING id`,
    [userId, keptSessionId],
  )
  return result.rows.map((row) => row.id)
}
