// SQL for two-step sign-in (#162): user_two_step and sign_in_challenges.
// The executor is either the pool or a transaction client.

export async function findTwoStep(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `SELECT encrypted_secret, confirmed_at, cardinality(recovery_code_hashes) AS recovery_code_count
     FROM user_two_step
     WHERE business_id = $1 AND user_id = $2`,
    [businessId, userId],
  )
  return result.rows[0] ?? null
}

// Starts a setup, or starts it again. Returns false when two-step sign-in is already on.
export async function saveUnconfirmedTwoStep(databaseExecutor, { businessId, userId, encryptedSecret }) {
  const result = await databaseExecutor.query(
    `INSERT INTO user_two_step (business_id, user_id, encrypted_secret)
     VALUES ($1, $2, $3)
     ON CONFLICT (user_id) DO UPDATE SET encrypted_secret = EXCLUDED.encrypted_secret, created_at = now()
       WHERE user_two_step.confirmed_at IS NULL AND user_two_step.business_id = EXCLUDED.business_id`,
    [businessId, userId, encryptedSecret],
  )
  return result.rowCount === 1
}

// The secret is compared too, so a setup that was started again meanwhile is not confirmed with the old secret's code.
export async function confirmTwoStep(databaseExecutor, { businessId, userId, encryptedSecret, step, recoveryCodeHashes }) {
  const result = await databaseExecutor.query(
    `UPDATE user_two_step SET confirmed_at = now(), last_used_step = $4, recovery_code_hashes = $5
     WHERE business_id = $1 AND user_id = $2 AND encrypted_secret = $3 AND confirmed_at IS NULL`,
    [businessId, userId, encryptedSecret, step, recoveryCodeHashes],
  )
  return result.rowCount === 1
}

export async function replaceRecoveryCodes(databaseExecutor, { businessId, userId, recoveryCodeHashes }) {
  const result = await databaseExecutor.query(
    `UPDATE user_two_step SET recovery_code_hashes = $3
     WHERE business_id = $1 AND user_id = $2 AND confirmed_at IS NOT NULL`,
    [businessId, userId, recoveryCodeHashes],
  )
  return result.rowCount === 1
}

// Returns whether two-step sign-in was on (an unfinished setup is deleted too, but does not count).
export async function deleteTwoStep(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM user_two_step WHERE business_id = $1 AND user_id = $2 RETURNING confirmed_at`,
    [businessId, userId],
  )
  return Boolean(result.rows[0]?.confirmed_at)
}

// Marks a code as used. False when this step, or a later one, was used already: of two requests with the same code,
// only one gets true.
export async function claimTimeStep(databaseExecutor, { businessId, userId, step }) {
  const result = await databaseExecutor.query(
    `UPDATE user_two_step SET last_used_step = $3
     WHERE business_id = $1 AND user_id = $2 AND confirmed_at IS NOT NULL AND last_used_step < $3`,
    [businessId, userId, step],
  )
  return result.rowCount === 1
}

export async function claimRecoveryCode(databaseExecutor, { businessId, userId, codeHash }) {
  const result = await databaseExecutor.query(
    `UPDATE user_two_step SET recovery_code_hashes = array_remove(recovery_code_hashes, $3)
     WHERE business_id = $1 AND user_id = $2 AND confirmed_at IS NOT NULL AND $3 = ANY (recovery_code_hashes)`,
    [businessId, userId, codeHash],
  )
  return result.rowCount === 1
}

export async function insertSignInChallenge(databaseExecutor, { businessId, userId, tokenHash, durationSeconds }) {
  await databaseExecutor.query(
    `INSERT INTO sign_in_challenges (business_id, user_id, token_hash, expires_at)
     VALUES ($1, $2, $3, now() + make_interval(secs => $4))`,
    [businessId, userId, tokenHash, durationSeconds],
  )
}

// The person behind an open challenge, in the same shape as findUserWithPasswordByEmail, without the password.
export async function findOpenSignInChallenge(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `SELECT users.id, users.business_id, users.name, users.email, users.role, users.email_verified_at,
            businesses.name AS business_name, businesses.slug AS business_slug,
            businesses.deletion_due_at AS business_deletion_due_at
     FROM sign_in_challenges
     JOIN users ON users.id = sign_in_challenges.user_id AND users.business_id = sign_in_challenges.business_id
     JOIN businesses ON businesses.id = users.business_id
     WHERE sign_in_challenges.token_hash = $1
       AND sign_in_challenges.expires_at > now()
       AND users.deactivated_at IS NULL`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}

// Single use: of two requests with the same challenge, only one gets true.
export async function claimSignInChallenge(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `DELETE FROM sign_in_challenges WHERE token_hash = $1 AND expires_at > now()`,
    [tokenHash],
  )
  return result.rowCount === 1
}

// A new password also ends the sign-ins that were started with the old one.
export async function deleteSignInChallengesForUser(databaseExecutor, { businessId, userId }) {
  await databaseExecutor.query(`DELETE FROM sign_in_challenges WHERE business_id = $1 AND user_id = $2`, [businessId, userId])
}
