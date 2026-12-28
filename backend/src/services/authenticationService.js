import bcrypt from 'bcrypt'
import { recordAuditEvent } from './auditLogService.js'
import { randomBytes } from 'node:crypto'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ConflictError, UnauthenticatedError, ValidationError } from '../shared/errors.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import { insertBusiness, findBusinessById } from '../repositories/businessesRepository.js'
import { createInitialConfigForBusiness } from '../modules/businessConfig/index.js'
import { isVerifiedWithoutEmail, queueVerificationEmail } from './emailVerificationService.js'
import { enqueueEmail } from '../email/emailDeliveryJob.js'
import { insertUser, findUserByEmail, findUserWithPasswordByEmail } from '../repositories/usersRepository.js'
import {
  insertSession,
  deleteSessionByTokenHash,
} from '../repositories/sessionsRepository.js'
import {
  findOpenInvitationByTokenHash,
  claimOpenInvitation,
  findInvitationPreviewByTokenHash,
} from '../repositories/userInvitationsRepository.js'
import { OWNER_ROLE } from '../utils/userRoles.js'
import { createWidgetKey } from '../utils/widgetKeys.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'
import { completeSignInChallenge, createSignInChallenge } from './twoStepService.js'
import { UNIQUE_VIOLATION_CODE } from '../db/databaseErrors.js'

// Native bcrypt hashes on the libuv thread pool, so a sign-in does not block the event loop (#145).
// Hashes made earlier by bcryptjs ($2a$/$2b$) verify unchanged.
const PASSWORD_HASH_COST = environmentConfig.passwordHashCost
// Unique among active users only (migration 014, #175).
const EMAIL_UNIQUE_CONSTRAINT_NAME = 'users_active_email_key'
const INVALID_CREDENTIALS_MESSAGE = 'Email or password is incorrect.'
const INVALID_INVITATION_MESSAGE = 'This invitation link is invalid, already used or expired.'

// Compared against when the email is unknown, so unknown and wrong-password cases take the same time.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-password-for-timing', PASSWORD_HASH_COST)

function createBusinessSlug(businessName) {
  const readableSlug = businessName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
  // A random suffix keeps two businesses with the same name from colliding on the unique slug.
  return `${readableSlug || 'business'}-${randomBytes(3).toString('hex')}`
}

function toPublicUser(userRow) {
  return {
    id: userRow.id,
    businessId: userRow.business_id,
    name: userRow.name,
    email: userRow.email,
    role: userRow.role,
    emailVerifiedAt: userRow.email_verified_at ?? null,
  }
}

// The user agent is kept so the person can tell their sessions apart on the account page (#206).
const USER_AGENT_MAXIMUM_LENGTH = 512

function toStoredUserAgent(userAgent) {
  const trimmedUserAgent = typeof userAgent === 'string' ? userAgent.trim() : ''
  return trimmedUserAgent ? trimmedUserAgent.slice(0, USER_AGENT_MAXIMUM_LENGTH) : null
}

async function createSessionForUser(databaseExecutor, userId, userAgent = null) {
  const sessionToken = generateSessionToken()
  await insertSession(databaseExecutor, {
    userId,
    tokenHash: hashSessionToken(sessionToken),
    durationSeconds: environmentConfig.sessionDurationSeconds,
    userAgent: toStoredUserAgent(userAgent),
  })
  return sessionToken
}

// Creates the business and its owner in one transaction.
//
// With email on, the caller gets the same answer whether or not the address already has an account (#153): nobody is
// signed in, and the email says what to do. A new owner gets the confirmation link, an existing person is told they
// already have an account. Returns { isEmailSent: true }.
// With email off (development) nothing could be sent, so the owner is signed in at once: { user, business, sessionToken }.
export async function signUpBusinessOwner({ businessName, name, email, password, userAgent = null }) {
  const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_COST)

  try {
    return await runInTransaction(async (client) => {
      const businessRow = await insertBusiness(client, {
        name: businessName,
        slug: createBusinessSlug(businessName),
        widgetKey: createWidgetKey(),
      })
      const userRow = await insertUser(client, {
        businessId: businessRow.id,
        name,
        email,
        passwordHash,
        role: OWNER_ROLE,
        isEmailVerified: isVerifiedWithoutEmail(),
      })
      await createInitialConfigForBusiness(client, { businessId: businessRow.id, createdByUserId: userRow.id })
      if (!userRow.email_verified_at) {
        await queueVerificationEmail(client, { businessId: businessRow.id, userId: userRow.id, email })
      }
      if (isEmailDeliveryEnabled()) {
        return { isEmailSent: true }
      }
      const sessionToken = await createSessionForUser(client, userRow.id, userAgent)

      return {
        user: toPublicUser(userRow),
        business: { id: businessRow.id, name: businessRow.name, slug: businessRow.slug, deletionDueAt: null },
        sessionToken,
      }
    })
  } catch (error) {
    if (error.code === UNIQUE_VIOLATION_CODE && error.constraint === EMAIL_UNIQUE_CONSTRAINT_NAME) {
      if (isEmailDeliveryEnabled()) {
        await sendAccountExistsEmail(email)
        return { isEmailSent: true }
      }
      throw new ConflictError('An account with this email already exists.')
    }
    throw error
  }
}

async function sendAccountExistsEmail(email) {
  const userRow = await findUserByEmail(pool, email)
  if (!userRow) {
    return // Removed a moment ago. The answer stays the same.
  }
  await enqueueEmail(pool, {
    businessId: userRow.business_id,
    template: 'accountExists',
    recipient: email,
    data: {
      signInLink: `${environmentConfig.staffAppBaseUrl}/sign-in`,
      resetLink: `${environmentConfig.staffAppBaseUrl}/forgot-password`,
    },
  })
}

// Creates a new session. Each sign-in gets its own session row and cookie.
async function openSession(client, userRow, { userAgent, details = {} }) {
  await recordAuditEvent(client, { businessId: userRow.business_id, actorUserId: userRow.id, action: 'auth.signed_in', details })
  const sessionToken = await createSessionForUser(client, userRow.id, userAgent)
  return {
    user: toPublicUser(userRow),
    business: {
      id: userRow.business_id,
      name: userRow.business_name,
      slug: userRow.business_slug,
      deletionDueAt: userRow.business_deletion_due_at,
    },
    sessionToken,
  }
}

// Checks the password. Returns { user, business, sessionToken }, or { challengeToken } when this person also needs a
// code (#162): then nobody is signed in until signInWithCode.
export async function signInUser({ email, password, userAgent = null }) {
  const userRow = await findUserWithPasswordByEmail(pool, email)
  const passwordHashToCheck = userRow ? userRow.password_hash : DUMMY_PASSWORD_HASH
  const isPasswordValid = await bcrypt.compare(password, passwordHashToCheck)

  if (!userRow || !isPasswordValid) {
    throw new UnauthenticatedError(INVALID_CREDENTIALS_MESSAGE)
  }

  const challengeToken = await createSignInChallenge({ businessId: userRow.business_id, userId: userRow.id })
  if (challengeToken) {
    return { challengeToken }
  }
  return runInTransaction((client) => openSession(client, userRow, { userAgent }))
}

// The second step: the code from the authenticator app, or a recovery code.
export async function signInWithCode({ challengeToken, code, userAgent = null }) {
  return completeSignInChallenge({ challengeToken, code }, (client, userRow, method) =>
    openSession(client, userRow, { userAgent, details: { method } }),
  )
}

// What the invitation page shows before accepting (#207), so the person knows which workspace invites them.
// Every unusable token gets the same answer as accepting it would.
export async function previewStaffInvitation({ token }) {
  const previewRow = await findInvitationPreviewByTokenHash(pool, hashSessionToken(token))
  if (!previewRow) {
    throw new ValidationError(INVALID_INVITATION_MESSAGE)
  }
  return {
    businessName: previewRow.business_name,
    email: previewRow.email,
    role: previewRow.role,
    inviterName: previewRow.inviter_name ?? null,
  }
}

// Accepts a staff invitation: creates the user with the invited role in the inviting business and
// signs them in. The token works once and only until it expires. Every unusable token gets the same answer.
export async function acceptStaffInvitation({ token, name, password, userAgent = null }) {
  const invitationTokenHash = hashSessionToken(token)

  // Checked before the slow password hash, so random tokens cannot make the server do bcrypt work.
  if (!(await findOpenInvitationByTokenHash(pool, invitationTokenHash))) {
    throw new ValidationError(INVALID_INVITATION_MESSAGE)
  }
  const passwordHash = await bcrypt.hash(password, PASSWORD_HASH_COST)

  try {
    return await runInTransaction(async (client) => {
      // The claim is the single-use guard: of two requests with the same token, only one gets a row.
      const invitationRow = await claimOpenInvitation(client, invitationTokenHash)
      if (!invitationRow) {
        throw new ValidationError(INVALID_INVITATION_MESSAGE)
      }
      const userRow = await insertUser(client, {
        businessId: invitationRow.business_id,
        name,
        email: invitationRow.email,
        passwordHash,
        role: invitationRow.role,
        // Opening the emailed link proves the address. A link the inviter received (email off) does not.
        isEmailVerified: invitationRow.is_emailed || isVerifiedWithoutEmail(),
      })
      const businessRow = await findBusinessById(client, invitationRow.business_id)
      await recordAuditEvent(client, {
        businessId: invitationRow.business_id,
        actorUserId: userRow.id,
        action: 'team.invitation_accepted',
        targetType: 'user',
        targetId: userRow.id,
        details: { role: invitationRow.role },
      })
      const sessionToken = await createSessionForUser(client, userRow.id, userAgent)

      return {
        user: toPublicUser(userRow),
        business: {
          id: businessRow.id,
          name: businessRow.name,
          slug: businessRow.slug,
          deletionDueAt: businessRow.deletion_due_at,
        },
        sessionToken,
      }
    })
  } catch (error) {
    // The email signed up on its own after the invitation was sent.
    if (error.code === UNIQUE_VIOLATION_CODE && error.constraint === EMAIL_UNIQUE_CONSTRAINT_NAME) {
      throw new ConflictError('An account with this email already exists.')
    }
    throw error
  }
}

export async function signOutSession(sessionTokenHash) {
  await deleteSessionByTokenHash(pool, sessionTokenHash)
}
