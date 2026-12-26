import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ConflictError, ForbiddenError, NotFoundError, UnavailableError, ValidationError } from '../shared/errors.js'
import { enqueueEmail } from '../email/emailDeliveryJob.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import {
  findUserEmailStatusInBusiness,
  isBusinessOwnerEmailVerified,
  markUserEmailVerifiedInBusiness,
} from '../repositories/usersRepository.js'
import {
  claimOpenEmailVerificationToken,
  deleteOpenEmailVerificationTokenForUser,
  findOpenEmailVerificationToken,
  insertEmailVerificationToken,
} from '../repositories/emailVerificationTokensRepository.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'

// Email verification (#205). A new owner gets a verify link by email; the token follows the password reset
// pattern (random, only its hash stored, single use, expiring). Accepting an emailed invitation or resetting the
// password also proves the address. While email is off (development), accounts are verified at once, because
// no link could reach them.
//
// A workspace is verified once its owner is. Until then its widget and AI mode stay off, and a sign-up still
// unverified after UNVERIFIED_SIGN_UP_LIFETIME_SECONDS is deleted with its workspace (workspace_deletion sweep).

export const UNVERIFIED_SIGN_UP_LIFETIME_SECONDS = 7 * 24 * 60 * 60
export const WORKSPACE_NOT_VERIFIED_MESSAGE =
  "Confirm the owner's email address first. Until then the chat widget and AI replies stay off."
const INVALID_VERIFICATION_MESSAGE = 'This confirmation link is invalid, already used or expired. Ask for a new one.'
const ALREADY_VERIFIED_MESSAGE = 'Your email address is already confirmed.'
const EMAIL_UNAVAILABLE_MESSAGE = 'Email is not available right now. Please try again later.'
const SECONDS_PER_HOUR = 60 * 60

function buildVerificationLink(verificationToken) {
  return `${environmentConfig.staffAppBaseUrl}/verify-email#token=${verificationToken}`
}

// True when the account starts verified: email is off, so no link could prove anything.
export function isVerifiedWithoutEmail() {
  return !isEmailDeliveryEnabled()
}

// Replaces the user's open token and queues the email. Pass the caller's transaction client (outbox rule).
export async function queueVerificationEmail(transactionClient, { businessId, userId, email }) {
  const verificationToken = generateSessionToken()
  const durationSeconds = environmentConfig.emailVerificationDurationSeconds
  await deleteOpenEmailVerificationTokenForUser(transactionClient, { businessId, userId })
  await insertEmailVerificationToken(transactionClient, {
    businessId,
    userId,
    tokenHash: hashSessionToken(verificationToken),
    durationSeconds,
  })
  await enqueueEmail(transactionClient, {
    businessId,
    template: 'emailVerification',
    recipient: email,
    data: {
      verificationLink: buildVerificationLink(verificationToken),
      expiresInHours: Math.round(durationSeconds / SECONDS_PER_HOUR),
      deleteAfterDays: Math.round(UNVERIFIED_SIGN_UP_LIFETIME_SECONDS / (24 * SECONDS_PER_HOUR)),
    },
  })
}

// "Send the email again", for the signed-in user.
export async function resendVerificationEmail({ businessId, userId }) {
  const userRow = await findUserEmailStatusInBusiness(pool, { businessId, userId })
  if (!userRow) {
    throw new NotFoundError('User not found.')
  }
  if (userRow.email_verified_at) {
    throw new ConflictError(ALREADY_VERIFIED_MESSAGE)
  }
  if (!isEmailDeliveryEnabled()) {
    throw new UnavailableError(EMAIL_UNAVAILABLE_MESSAGE)
  }
  await runInTransaction((client) => queueVerificationEmail(client, { businessId, userId, email: userRow.email }))
}

// Uses a verify link. Works without a session, so the link can be opened in any browser.
// Returns { businessId, userId, emailVerifiedAt }.
export async function verifyEmail({ token }) {
  const tokenHash = hashSessionToken(token)
  if (!(await findOpenEmailVerificationToken(pool, tokenHash))) {
    throw new ValidationError(INVALID_VERIFICATION_MESSAGE)
  }
  return runInTransaction(async (client) => {
    const tokenRow = await claimOpenEmailVerificationToken(client, tokenHash)
    if (!tokenRow) {
      throw new ValidationError(INVALID_VERIFICATION_MESSAGE)
    }
    const identity = { businessId: tokenRow.business_id, userId: tokenRow.user_id }
    const userRow = await markUserEmailVerifiedInBusiness(client, identity)
    if (!userRow) {
      throw new ValidationError(INVALID_VERIFICATION_MESSAGE)
    }
    return { ...identity, emailVerifiedAt: userRow.email_verified_at }
  })
}

// Throws 403 while the workspace's owner has not confirmed their email.
export async function requireVerifiedWorkspace(databaseExecutor, { businessId }) {
  if (!(await isBusinessOwnerEmailVerified(databaseExecutor, { businessId }))) {
    throw new ForbiddenError(WORKSPACE_NOT_VERIFIED_MESSAGE)
  }
}
