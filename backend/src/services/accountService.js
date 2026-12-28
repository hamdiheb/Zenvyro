import bcrypt from 'bcrypt'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../shared/errors.js'
import { enqueueEmail } from '../email/emailDeliveryJob.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import {
  findUserEmailStatusInBusiness,
  findUserPasswordHashInBusiness,
  isEmailTaken,
  updateUserEmailInBusiness,
  updateUserNameInBusiness,
  updateUserPasswordInBusiness,
} from '../repositories/usersRepository.js'
import {
  deleteOtherSessionsOfUser,
  deleteSessionOfUser,
  findLiveSessionsForUser,
} from '../repositories/sessionsRepository.js'
import {
  claimOpenEmailChangeToken,
  deleteOpenEmailChangeTokenForUser,
  findOpenEmailChangeToken,
  findPendingEmailChangeForUser,
  insertEmailChangeToken,
} from '../repositories/emailChangeTokensRepository.js'
import { findNotificationSettings, updateNotificationSettings } from '../repositories/notificationSettingsRepository.js'
import { deleteOpenPasswordResetTokenForUser } from '../repositories/passwordResetTokensRepository.js'
import { deleteSignInChallengesForUser } from '../repositories/twoStepRepository.js'
import { recordAuditEvent } from './auditLogService.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'
import { disableTwoStep, getTwoStepStatus, renewRecoveryCodes, startTwoStepSetup } from './twoStepService.js'
import { WRONG_PASSWORD_MESSAGE, SESSION_NOT_FOUND_MESSAGE } from '../shared/messages.js'
import { UNIQUE_VIOLATION_CODE } from '../db/databaseErrors.js'
import { runAcrossBusinesses } from '../db/tenantContext.js'

// Account settings (#206): a signed-in staff member manages their own name, email, password and sessions.
// Rules:
//   - Changing the email or password needs the current password. A wrong one answers 403 (not 401, which the app
//     reads as "signed out"); the routes limit wrong guesses.
//   - A new email only replaces the old one once the link sent to it is used, so the account never moves to an
//     inbox nobody can read. The old address is told afterwards. While email is off (development) the change
//     happens at once, the same rule as sign-up verification.
//   - A new password ends every other session, and any open reset link, but keeps the one in use.

const USER_NOT_FOUND_MESSAGE = 'User not found.'
const SAME_EMAIL_MESSAGE = 'This is already your email address.'
const EMAIL_TAKEN_MESSAGE = 'This email address is already used by another account.'
const INVALID_EMAIL_CHANGE_MESSAGE = 'This confirmation link is invalid, already used or expired. Ask for a new one.'
const CURRENT_SESSION_MESSAGE = 'This is the session you are using. Sign out instead.'
const SECONDS_PER_HOUR = 60 * 60

function toPublicUser(userRow) {
  return {
    id: userRow.id,
    name: userRow.name,
    email: userRow.email,
    role: userRow.role,
    emailVerifiedAt: userRow.email_verified_at ?? null,
  }
}

async function requireCurrentPassword({ businessId, userId, password }) {
  const passwordHash = await findUserPasswordHashInBusiness(pool, { businessId, userId })
  const isPasswordValid = passwordHash ? await bcrypt.compare(password, passwordHash) : false
  if (!isPasswordValid) {
    throw new ForbiddenError(WRONG_PASSWORD_MESSAGE)
  }
}

// ---- Profile ----

// What the account page shows: the new email waiting for confirmation, if any, and whether two-step sign-in is on.
export async function getAccount({ businessId, userId }) {
  const pendingEmailChange = await findPendingEmailChangeForUser(pool, { businessId, userId })
  return {
    pendingEmail: pendingEmailChange
      ? { email: pendingEmailChange.new_email, expiresAt: pendingEmailChange.expires_at }
      : null,
    twoStep: await getTwoStepStatus({ businessId, userId }),
  }
}

export async function updateName({ businessId, userId, name }) {
  const userRow = await updateUserNameInBusiness(pool, { businessId, userId, name })
  if (!userRow) {
    throw new NotFoundError(USER_NOT_FOUND_MESSAGE)
  }
  return toPublicUser(userRow)
}

// ---- Email ----

function buildEmailChangeLink(changeToken) {
  return `${environmentConfig.staffAppBaseUrl}/confirm-email-change#token=${changeToken}`
}

function buildPasswordResetPageLink() {
  return `${environmentConfig.staffAppBaseUrl}/forgot-password`
}

// Returns { user, isPending }: isPending is true when a link went to the new address, false when email is off and
// the change was made at once.
export async function requestEmailChange({ businessId, userId, newEmail, password }) {
  await requireCurrentPassword({ businessId, userId, password })

  const userRow = await findUserEmailStatusInBusiness(pool, { businessId, userId })
  if (!userRow) {
    throw new NotFoundError(USER_NOT_FOUND_MESSAGE)
  }
  if (userRow.email === newEmail) {
    throw new ValidationError(SAME_EMAIL_MESSAGE)
  }
  if (await runAcrossBusinesses(() => isEmailTaken(pool, newEmail))) {
    throw new ConflictError(EMAIL_TAKEN_MESSAGE)
  }

  if (!isEmailDeliveryEnabled()) {
    const updatedUserRow = await runInTransaction(async (client) => {
      const changedRow = await changeEmailNow({ businessId, userId, email: newEmail }, client)
      await recordAuditEvent(client, { businessId, actorUserId: userId, action: 'auth.email_changed', targetType: 'user', targetId: userId })
      return changedRow
    })
    return { user: toPublicUser(updatedUserRow), isPending: false }
  }

  const changeToken = generateSessionToken()
  const durationSeconds = environmentConfig.emailChangeDurationSeconds
  await runInTransaction(async (client) => {
    await deleteOpenEmailChangeTokenForUser(client, { businessId, userId })
    await insertEmailChangeToken(client, {
      businessId,
      userId,
      newEmail,
      tokenHash: hashSessionToken(changeToken),
      durationSeconds,
    })
    await enqueueEmail(client, {
      businessId,
      template: 'emailChange',
      recipient: newEmail,
      data: {
        confirmationLink: buildEmailChangeLink(changeToken),
        newEmail,
        expiresInHours: Math.round(durationSeconds / SECONDS_PER_HOUR),
      },
    })
  })
  return { user: null, isPending: true }
}

export async function cancelEmailChange({ businessId, userId }) {
  await deleteOpenEmailChangeTokenForUser(pool, { businessId, userId })
}

async function changeEmailNow({ businessId, userId, email }, databaseExecutor = pool) {
  try {
    const updatedUserRow = await updateUserEmailInBusiness(databaseExecutor, { businessId, userId, email })
    if (!updatedUserRow) {
      throw new NotFoundError(USER_NOT_FOUND_MESSAGE)
    }
    return updatedUserRow
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION_CODE) {
      throw new ConflictError(EMAIL_TAKEN_MESSAGE)
    }
    throw error
  }
}

// Uses a change-of-email link. Works without a session, so the link can be opened in any browser.
// Returns { businessId, userId, user }.
export async function confirmEmailChange({ token }) {
  const tokenHash = hashSessionToken(token)
  if (!(await findOpenEmailChangeToken(pool, tokenHash))) {
    throw new ValidationError(INVALID_EMAIL_CHANGE_MESSAGE)
  }
  return runInTransaction(async (client) => {
    const tokenRow = await claimOpenEmailChangeToken(client, tokenHash)
    if (!tokenRow) {
      throw new ValidationError(INVALID_EMAIL_CHANGE_MESSAGE)
    }
    const identity = { businessId: tokenRow.business_id, userId: tokenRow.user_id }
    const previousUserRow = await findUserEmailStatusInBusiness(client, identity)
    if (!previousUserRow) {
      throw new ValidationError(INVALID_EMAIL_CHANGE_MESSAGE)
    }
    const updatedUserRow = await changeEmailNow({ ...identity, email: tokenRow.new_email }, client)
    await recordAuditEvent(client, {
      businessId: identity.businessId,
      actorUserId: identity.userId,
      action: 'auth.email_changed',
      targetType: 'user',
      targetId: identity.userId,
    })
    // A reset link sent to the old address must not work any more.
    await deleteOpenPasswordResetTokenForUser(client, identity)
    await enqueueEmail(client, {
      businessId: identity.businessId,
      template: 'emailChanged',
      recipient: previousUserRow.email,
      data: { newEmail: updatedUserRow.email, resetLink: buildPasswordResetPageLink() },
    })
    return { ...identity, user: toPublicUser(updatedUserRow) }
  })
}

// ---- Password ----

// Returns the ids of the sessions it ended, so the caller can close their live sockets.
export async function changePassword({ businessId, userId, currentSessionId, currentPassword, newPassword }) {
  await requireCurrentPassword({ businessId, userId, password: currentPassword })
  const passwordHash = await bcrypt.hash(newPassword, environmentConfig.passwordHashCost)

  return runInTransaction(async (client) => {
    if (!(await updateUserPasswordInBusiness(client, { businessId, userId, passwordHash }))) {
      throw new NotFoundError(USER_NOT_FOUND_MESSAGE)
    }
    await deleteOpenPasswordResetTokenForUser(client, { businessId, userId })
    await deleteSignInChallengesForUser(client, { businessId, userId })
    await recordAuditEvent(client, { businessId, actorUserId: userId, action: 'auth.password_changed', targetType: 'user', targetId: userId })
    return deleteOtherSessionsOfUser(client, { userId, keptSessionId: currentSessionId })
  })
}

// ---- Two-step sign-in (#162) ----
// Every change needs the current password, so an unlocked computer is not enough.

export async function startTwoStep({ businessId, userId, email, password }) {
  await requireCurrentPassword({ businessId, userId, password })
  return startTwoStepSetup({ businessId, userId, email })
}

export async function turnOffTwoStep({ businessId, userId, password }) {
  await requireCurrentPassword({ businessId, userId, password })
  await disableTwoStep({ businessId, userId })
}

export async function createNewRecoveryCodes({ businessId, userId, password }) {
  await requireCurrentPassword({ businessId, userId, password })
  return renewRecoveryCodes({ businessId, userId })
}

// ---- Sessions ----

export async function listSessions({ userId, currentSessionId }) {
  const sessionRows = await findLiveSessionsForUser(pool, userId)
  return sessionRows.map((sessionRow) => ({
    id: sessionRow.id,
    userAgent: sessionRow.user_agent,
    createdAt: sessionRow.created_at,
    lastSeenAt: sessionRow.last_seen_at,
    expiresAt: sessionRow.expires_at,
    isCurrent: sessionRow.id === currentSessionId,
  }))
}

export async function endSession({ userId, currentSessionId, sessionId }) {
  if (sessionId === currentSessionId) {
    throw new ValidationError(CURRENT_SESSION_MESSAGE)
  }
  if (!(await deleteSessionOfUser(pool, { userId, sessionId }))) {
    throw new NotFoundError(SESSION_NOT_FOUND_MESSAGE)
  }
}

// Returns the ids of the sessions it ended.
export async function endOtherSessions({ userId, currentSessionId }) {
  return deleteOtherSessionsOfUser(pool, { userId, keptSessionId: currentSessionId })
}

// Which live notices this person wants (#224): { newConversations, needsPerson, assignments, escalationEmails }.
export async function getNotificationSettings({ businessId, userId }) {
  return findNotificationSettings(pool, { businessId, userId })
}

export async function changeNotificationSettings({ businessId, userId, changes }) {
  return updateNotificationSettings(pool, { businessId, userId, changes })
}
