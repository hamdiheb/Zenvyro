// SQL for the users table. The executor is either the pool or a transaction client.
// password_hash is only selected where sign-in needs it; it is never returned to the client.
// Sign-up inserts the owner; accepting an invitation inserts an admin or agent.
// isEmailVerified: the person already proved the address (an emailed invitation), or email is off (#205).
export async function insertUser(databaseExecutor, { businessId, name, email, passwordHash, role, isEmailVerified = false }) {
  const result = await databaseExecutor.query(
    `INSERT INTO users (business_id, name, email, password_hash, role, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, CASE WHEN $6 THEN now() END)
     RETURNING id, business_id, name, email, role, email_verified_at, created_at`,
    [businessId, name, email, passwordHash, role, isEmailVerified],
  )
  return result.rows[0]
}

// Emails are unique among active users (one business per staff member), so this finds at most one user.
// Deactivated users (removed staff, #175) are never returned by the lookups below: they keep their rows
// only so history still shows who did what.
export async function findUserByEmail(databaseExecutor, email) {
  const result = await databaseExecutor.query(
    `SELECT id, business_id, role FROM users WHERE email = $1 AND deactivated_at IS NULL`,
    [email],
  )
  return result.rows[0] ?? null
}

// Changes a staff member's role inside one business. The owner row is never changed here.
// Returns the updated row, or null when no non-owner user with this id exists in the business.
export async function updateUserRoleInBusiness(databaseExecutor, { businessId, userId, role }) {
  const result = await databaseExecutor.query(
    `UPDATE users
     SET role = $3
     WHERE id = $1 AND business_id = $2 AND role <> 'owner' AND deactivated_at IS NULL
     RETURNING id, name, email, role`,
    [userId, businessId, role],
  )
  return result.rows[0] ?? null
}

// Removes a staff member from one business by deactivating them (#175): the row stays, so the messages,
// approvals and versions they made keep their author. The owner is never removed. Returns 0 when there is
// no active non-owner user with this id in the business.
export async function deactivateUserInBusiness(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `UPDATE users
     SET deactivated_at = now()
     WHERE id = $1 AND business_id = $2 AND role <> 'owner' AND deactivated_at IS NULL`,
    [userId, businessId],
  )
  return result.rowCount
}

export async function findUserWithPasswordByEmail(databaseExecutor, email) {
  const result = await databaseExecutor.query(
    `SELECT users.id, users.business_id, users.name, users.email, users.role, users.password_hash, users.email_verified_at,
            businesses.name AS business_name, businesses.slug AS business_slug,
            businesses.deletion_due_at AS business_deletion_due_at
     FROM users
     JOIN businesses ON businesses.id = users.business_id
     WHERE users.email = $1 AND users.deactivated_at IS NULL`,
    [email],
  )
  return result.rows[0] ?? null
}

// Confirms a staff id belongs to this business, so a conversation can only be assigned inside it.
export async function findUserInBusiness(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `SELECT id, business_id, name, email, role
     FROM users
     WHERE id = $1 AND business_id = $2 AND deactivated_at IS NULL`,
    [userId, businessId],
  )
  return result.rows[0] ?? null
}

// Lists every staff member of a business, by name. Never selects password_hash.
export async function findUsersForBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT id, name, email, role, email_verified_at
     FROM users
     WHERE business_id = $1 AND deactivated_at IS NULL
     ORDER BY name, id`,
    [businessId],
  )
  return result.rows
}

// Sets a new password for an active user (#201). Returns false when the user is gone or deactivated.
export async function updateUserPasswordInBusiness(databaseExecutor, { businessId, userId, passwordHash }) {
  const result = await databaseExecutor.query(
    `UPDATE users SET password_hash = $3
     WHERE id = $1 AND business_id = $2 AND deactivated_at IS NULL`,
    [userId, businessId, passwordHash],
  )
  return result.rowCount === 1
}

// The password hash of one active staff member, to confirm a sensitive action such as deleting the workspace (#203).
export async function findUserPasswordHashInBusiness(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `SELECT password_hash FROM users WHERE id = $1 AND business_id = $2 AND deactivated_at IS NULL`,
    [userId, businessId],
  )
  return result.rows[0]?.password_hash ?? null
}

// ---- Account settings (#206) ----

// Returns the updated row, or null for an unknown or removed user.
export async function updateUserNameInBusiness(databaseExecutor, { businessId, userId, name }) {
  const result = await databaseExecutor.query(
    `UPDATE users SET name = $3
     WHERE id = $1 AND business_id = $2 AND deactivated_at IS NULL
     RETURNING id, name, email, role, email_verified_at`,
    [userId, businessId, name],
  )
  return result.rows[0] ?? null
}

// True when any account holds this email, removed ones included: the unique index covers them too.
export async function isEmailTaken(databaseExecutor, email) {
  const result = await databaseExecutor.query(`SELECT 1 FROM users WHERE email = $1`, [email])
  return result.rowCount > 0
}

// Moves the account to a confirmed new address: the link proved it, so it counts as verified.
// Throws the unique violation (23505) when the address was taken meanwhile. Returns the row, or null.
export async function updateUserEmailInBusiness(databaseExecutor, { businessId, userId, email }) {
  const result = await databaseExecutor.query(
    `UPDATE users SET email = $3, email_verified_at = now()
     WHERE id = $1 AND business_id = $2 AND deactivated_at IS NULL
     RETURNING id, name, email, role, email_verified_at`,
    [userId, businessId, email],
  )
  return result.rows[0] ?? null
}

// ---- Email verification (#205) ----

// Marks the address verified (keeps the first date). Returns the row, or null for an unknown or removed user.
export async function markUserEmailVerifiedInBusiness(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `UPDATE users SET email_verified_at = COALESCE(email_verified_at, now())
     WHERE id = $1 AND business_id = $2 AND deactivated_at IS NULL
     RETURNING id, email, email_verified_at`,
    [userId, businessId],
  )
  return result.rows[0] ?? null
}

export async function findUserEmailStatusInBusiness(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `SELECT id, email, email_verified_at FROM users WHERE id = $1 AND business_id = $2 AND deactivated_at IS NULL`,
    [userId, businessId],
  )
  return result.rows[0] ?? null
}

// A workspace counts as verified unless its owner has not confirmed their email: until then its widget and AI
// mode stay off. A workspace with no owner account (the seeded demo business) counts as verified.
export async function isBusinessOwnerEmailVerified(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT NOT EXISTS (
       SELECT 1 FROM users
       WHERE business_id = $1 AND role = 'owner' AND email_verified_at IS NULL
     ) AS is_verified`,
    [businessId],
  )
  return result.rows[0].is_verified
}

// Workspaces whose owner signed up more than olderThanSeconds ago and never verified, not yet scheduled for deletion.
export async function findBusinessIdsWithStaleUnverifiedOwner(databaseExecutor, { olderThanSeconds, maximumCount }) {
  const result = await databaseExecutor.query(
    `SELECT users.business_id
     FROM users
     JOIN businesses ON businesses.id = users.business_id
     WHERE users.role = 'owner'
       AND users.email_verified_at IS NULL
       AND users.created_at < now() - make_interval(secs => $1)
       AND businesses.deletion_due_at IS NULL
     ORDER BY users.created_at
     LIMIT $2`,
    [olderThanSeconds, maximumCount],
  )
  return result.rows.map((row) => row.business_id)
}

// ---- Ownership transfer (#207) ----

// The owner becomes an admin. Returns false when this user is no longer the active owner (a transfer already ran).
export async function demoteOwnerToAdmin(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `UPDATE users SET role = 'admin'
     WHERE id = $1 AND business_id = $2 AND role = 'owner' AND deactivated_at IS NULL`,
    [userId, businessId],
  )
  return result.rowCount === 1
}

// An active admin with a confirmed email becomes the owner. Returns the row, or null when they no longer qualify.
// Run it after demoteOwnerToAdmin: the database allows one owner per business.
export async function promoteAdminToOwner(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `UPDATE users SET role = 'owner'
     WHERE id = $1 AND business_id = $2 AND role = 'admin' AND deactivated_at IS NULL AND email_verified_at IS NOT NULL
     RETURNING id, name, email, role, email_verified_at`,
    [userId, businessId],
  )
  return result.rows[0] ?? null
}
