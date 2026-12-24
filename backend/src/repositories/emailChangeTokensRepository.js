// SQL for the email_change_tokens table (#206). Only token_hash (SHA-256 hex) is stored, never the token.
// The executor is either the pool or a transaction client.

// Removes the user's open request, so a new one replaces it, or the person cancels it. Returns how many went.
export async function deleteOpenEmailChangeTokenForUser(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM email_change_tokens WHERE business_id = $1 AND user_id = $2 AND used_at IS NULL`,
    [businessId, userId],
  )
  return result.rowCount
}

export async function insertEmailChangeToken(databaseExecutor, { businessId, userId, newEmail, tokenHash, durationSeconds }) {
  await databaseExecutor.query(
    `INSERT INTO email_change_tokens (business_id, user_id, new_email, token_hash, expires_at)
     VALUES ($1, $2, $3, $4, now() + make_interval(secs => $5))`,
    [businessId, userId, newEmail, tokenHash, durationSeconds],
  )
}

// The address waiting for confirmation, shown on the account page. Expired requests do not count.
export async function findPendingEmailChangeForUser(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `SELECT new_email, expires_at FROM email_change_tokens
     WHERE business_id = $1 AND user_id = $2 AND used_at IS NULL AND expires_at > now()`,
    [businessId, userId],
  )
  return result.rows[0] ?? null
}

// Read-only check that a token can still be used. Using it is decided by claimOpenEmailChangeToken.
export async function findOpenEmailChangeToken(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `SELECT id FROM email_change_tokens
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}

// Marks the token used in one statement, so two requests with the same token cannot both win.
// Returns { business_id, user_id, new_email }, or null when the token is unknown, used or expired.
export async function claimOpenEmailChangeToken(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `UPDATE email_change_tokens
     SET used_at = now()
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
     RETURNING business_id, user_id, new_email`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}
