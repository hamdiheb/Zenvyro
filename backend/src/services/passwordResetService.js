import bcrypt from 'bcrypt'
import { deleteSignInChallengesForUser } from '../repositories/twoStepRepository.js'
import { recordAuditEvent } from './auditLogService.js'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ValidationError } from '../shared/errors.js'
import {
  findUserByEmail,
  markUserEmailVerifiedInBusiness,
  updateUserPasswordInBusiness,
} from '../repositories/usersRepository.js'
import { deleteSessionsForUser } from '../repositories/sessionsRepository.js'
import {
  claimOpenPasswordResetToken,
  deleteOpenPasswordResetTokenForUser,
  findOpenPasswordResetToken,
  insertPasswordResetToken,
} from '../repositories/passwordResetTokensRepository.js'
import { enqueueEmail } from '../email/emailDeliveryJob.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import { logger } from '../observability/logger.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'

// Password reset (#201). The token follows the invitation pattern: random, only its hash stored, single use,
// expiring. Asking for a reset never says whether the email has an account.

const INVALID_RESET_MESSAGE = 'This reset link is invalid, already used or expired. Ask for a new one.'
const SECONDS_PER_MINUTE = 60

function buildResetLink(resetToken) {
  return `${environmentConfig.staffAppBaseUrl}/reset-password#token=${resetToken}`
}

// Emails a reset link when the email belongs to an active staff member. Does nothing otherwise, and the
// caller answers the same way in both cases.
export async function requestPasswordReset({ email }) {
  if (!isEmailDeliveryEnabled()) {
    logger.warn('Password reset asked for while email is off (EMAIL_PROVIDER is not set); nothing was sent.')
    return
  }
  const userRow = await findUserByEmail(pool, email)
  if (!userRow) {
    return
  }

  const resetToken = generateSessionToken()
  const durationSeconds = environmentConfig.passwordResetDurationSeconds
  await runInTransaction(async (client) => {
    await deleteOpenPasswordResetTokenForUser(client, { businessId: userRow.business_id, userId: userRow.id })
    await insertPasswordResetToken(client, {
      businessId: userRow.business_id,
      userId: userRow.id,
      tokenHash: hashSessionToken(resetToken),
      durationSeconds,
    })
    await enqueueEmail(client, {
      businessId: userRow.business_id,
      template: 'passwordReset',
      recipient: email,
      data: { resetLink: buildResetLink(resetToken), expiresInMinutes: Math.round(durationSeconds / SECONDS_PER_MINUTE) },
    })
  })
}

// Sets the new password and ends every session of the user. Returns { businessId, userId } so the caller
// can close the user's live sockets.
export async function resetPassword({ token, password }) {
  const tokenHash = hashSessionToken(token)

  // Checked before the slow password hash, so random tokens cannot make the server do bcrypt work.
  if (!(await findOpenPasswordResetToken(pool, tokenHash))) {
    throw new ValidationError(INVALID_RESET_MESSAGE)
  }
  const passwordHash = await bcrypt.hash(password, environmentConfig.passwordHashCost)

  return runInTransaction(async (client) => {
    // The claim is the single-use guard: of two requests with the same token, only one gets a row.
    const tokenRow = await claimOpenPasswordResetToken(client, tokenHash)
    if (!tokenRow) {
      throw new ValidationError(INVALID_RESET_MESSAGE)
    }
    const identity = { businessId: tokenRow.business_id, userId: tokenRow.user_id }
    // The user was removed after asking: the token is spent and nothing changes.
    if (!(await updateUserPasswordInBusiness(client, { ...identity, passwordHash }))) {
      throw new ValidationError(INVALID_RESET_MESSAGE)
    }
    // The link came by email, so the address is proven too (#205).
    await markUserEmailVerifiedInBusiness(client, identity)
    await deleteSessionsForUser(client, identity.userId)
    await deleteSignInChallengesForUser(client, identity)
    await recordAuditEvent(client, {
      businessId: identity.businessId,
      actorUserId: identity.userId,
      action: 'auth.password_reset',
      targetType: 'user',
      targetId: identity.userId,
    })
    return identity
  })
}
