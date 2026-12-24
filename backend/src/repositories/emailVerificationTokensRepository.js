// SQL for the email_verification_tokens table (#205). Only token_hash (SHA-256 hex) is stored, never the token.
// The executor is either the pool or a transaction client.

// Removes the user's open token, so a new request replaces it.
export async function deleteOpenEmailVerificationTokenForUser(databaseExecutor, { businessId, userId }) {
  await databaseExecutor.query(
    `DELETE FROM email_verification_tokens WHERE business_id = $1 AND user_id = $2 AND used_at IS NULL`,
    [businessId, userId],
  )
}

export async function insertEmailVerificationToken(databaseExecutor, { businessId, userId, tokenHash, durationSeconds }) {
  await databaseExecutor.query(
    `INSERT INTO email_verification_tokens (business_id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
    [businessId, userId, tokenHash, durationSeconds],
  )
}

// Read-only check that a token can still be used. Using it is decided by claimOpenEmailVerificationToken.
export async function findOpenEmailVerificationToken(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `SELECT id FROM email_verification_tokens
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}

// Marks the token used in one statement, so two requests with the same token cannot both win.
// Returns { business_id, user_id }, or null when the token is unknown, used or expired.
export async function claimOpenEmailVerificationToken(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `UPDATE email_verification_tokens
     SET used_at = now()
     WHERE token_hash = $1 AND used_at IS NULL AND expires_at > now()
     RETURNING business_id, user_id`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}
