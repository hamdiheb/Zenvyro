// SQL for the user_invitations table. Only token_hash (SHA-256 hex) is stored, never the raw token.
// The executor is either the pool or a transaction client.

// Removes the open invitation for this email in this business, so a re-invite replaces it.
export async function deleteOpenInvitationForEmail(databaseExecutor, { businessId, email }) {
  await databaseExecutor.query(
    `DELETE FROM user_invitations
     WHERE business_id = $1 AND email = $2 AND accepted_at IS NULL`,
    [businessId, email],
  )
}

export async function insertInvitation(
  databaseExecutor,
  { businessId, email, role, tokenHash, invitedByUserId, durationSeconds, isEmailed = false },
) {
  const result = await databaseExecutor.query(
    `INSERT INTO user_invitations (business_id, email, role, token_hash, invited_by_user_id, expires_at, is_emailed)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(secs => $6), $7)
     RETURNING id, business_id, email, role, invited_by_user_id, created_at, expires_at`,
    [businessId, email, role, tokenHash, invitedByUserId, durationSeconds, isEmailed],
  )
  return result.rows[0]
}

// Read-only check that a token can still be accepted. Accepting is decided by claimOpenInvitation.
export async function findOpenInvitationByTokenHash(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `SELECT id FROM user_invitations
     WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}

// Marks the invitation accepted in one statement, so two requests with the same token cannot both win.
// Returns null when the token is unknown, already used or expired.
export async function claimOpenInvitation(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `UPDATE user_invitations
     SET accepted_at = now()
     WHERE token_hash = $1 AND accepted_at IS NULL AND expires_at > now()
     RETURNING id, business_id, email, role, is_emailed`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}

// ---- Pending invitations on the Team page (#207) ----

const INVITATION_COLUMNS = `id, email, role, invited_by_user_id, created_at, expires_at`

// Every invitation not accepted yet, newest first. Expired ones are listed too, so they can be sent again.
export async function findOpenInvitationsForBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT ${INVITATION_COLUMNS}
     FROM user_invitations
     WHERE business_id = $1 AND accepted_at IS NULL
     ORDER BY created_at DESC, id`,
    [businessId],
  )
  return result.rows
}

export async function findOpenInvitationInBusiness(databaseExecutor, { businessId, invitationId }) {
  const result = await databaseExecutor.query(
    `SELECT ${INVITATION_COLUMNS}
     FROM user_invitations
     WHERE id = $1 AND business_id = $2 AND accepted_at IS NULL`,
    [invitationId, businessId],
  )
  return result.rows[0] ?? null
}

// Cancels an invitation: its link stops working at once. Returns false when there is no open invitation with this id.
export async function deleteOpenInvitationInBusiness(databaseExecutor, { businessId, invitationId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM user_invitations WHERE id = $1 AND business_id = $2 AND accepted_at IS NULL`,
    [invitationId, businessId],
  )
  return result.rowCount === 1
}

// Cancels every open invitation this staff member sent (#152), when they are removed or their role changes, so a
// removed or demoted admin cannot come back through a link they kept. Returns how many were cancelled.
export async function deleteOpenInvitationsSentByUser(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM user_invitations
     WHERE business_id = $1 AND invited_by_user_id = $2 AND accepted_at IS NULL`,
    [businessId, userId],
  )
  return result.rowCount
}

// What the invitation page shows before the person accepts: who invites them, to which workspace, as what.
export async function findInvitationPreviewByTokenHash(databaseExecutor, tokenHash) {
  const result = await databaseExecutor.query(
    `SELECT user_invitations.email,
            user_invitations.role,
            businesses.name AS business_name,
            inviters.name AS inviter_name
     FROM user_invitations
     JOIN businesses ON businesses.id = user_invitations.business_id
     LEFT JOIN users AS inviters ON inviters.id = user_invitations.invited_by_user_id
     WHERE user_invitations.token_hash = $1
       AND user_invitations.accepted_at IS NULL
       AND user_invitations.expires_at > now()`,
    [tokenHash],
  )
  return result.rows[0] ?? null
}
