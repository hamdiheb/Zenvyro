import { randomBytes } from 'node:crypto'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { ConflictError, TooManyAttemptsError, UnauthenticatedError, UnavailableError, ValidationError } from '../shared/errors.js'
import { createPostgresRateLimiter } from '../rateLimiting/postgresRateLimiter.js'
import { decryptSecret, encryptSecret } from '../utils/secretBox.js'
import { buildAuthenticatorUri, encodeBase32, findMatchingTimeStep, generateTimeBasedSecret } from '../utils/timeBasedCode.js'
import {
  claimRecoveryCode,
  claimSignInChallenge,
  claimTimeStep,
  confirmTwoStep,
  deleteTwoStep,
  findOpenSignInChallenge,
  findTwoStep,
  insertSignInChallenge,
  replaceRecoveryCodes,
  saveUnconfirmedTwoStep,
} from '../repositories/twoStepRepository.js'
import { deleteOtherSessionsOfUser } from '../repositories/sessionsRepository.js'
import { recordAuditEvent } from './auditLogService.js'
import { generateSessionToken, hashSessionToken } from './sessionTokenService.js'

// Two-step sign-in (#162): after the password, a code from an authenticator app. Each person switches it on for
// their own account. The callers check the password first (accountService, authenticationService).
//   - A code works once, and only for about a minute.
//   - Ten recovery codes, each good for one sign-in, for a lost phone. They are shown once.
//   - Tries are counted per person, so a new challenge does not give new tries.

const CHALLENGE_DURATION_SECONDS = 5 * 60
const RECOVERY_CODE_COUNT = 10
const RECOVERY_CODE_BYTES = 10
const CODE_ATTEMPTS_RULE = Object.freeze({ limit: 10, windowMilliseconds: 15 * 60_000 })

const NOT_AVAILABLE_MESSAGE = 'Two-step sign-in is not switched on on this server.'
const ALREADY_ON_MESSAGE = 'Two-step sign-in is already on.'
const NOT_ON_MESSAGE = 'Two-step sign-in is not on.'
const WRONG_CODE_MESSAGE = 'The code is not correct. Wait for a new one and try again.'
const SETUP_ENDED_MESSAGE = 'This setup has ended. Start again.'
const CHALLENGE_ENDED_MESSAGE = 'This took too long. Please sign in again.'
const TOO_MANY_CODES_MESSAGE = 'Too many codes were tried. Please wait 15 minutes and try again.'

const attemptLimiter = createPostgresRateLimiter()

function readKey() {
  const key = environmentConfig.integrationEncryptionKey
  if (!key) {
    throw new UnavailableError(NOT_AVAILABLE_MESSAGE)
  }
  return key
}

// "abcd-efgh-ijkl-mnop": 80 random bits, so a plain SHA-256 is enough to store it.
function createRecoveryCodes() {
  return Array.from({ length: RECOVERY_CODE_COUNT }, () =>
    encodeBase32(randomBytes(RECOVERY_CODE_BYTES)).toLowerCase().match(/.{4}/g).join('-'),
  )
}

function hashRecoveryCode(code) {
  return hashSessionToken(code.toLowerCase().replace(/[^a-z0-9]/g, ''))
}

// ---- The account page ----

export async function getTwoStepStatus({ businessId, userId }) {
  const row = await findTwoStep(pool, { businessId, userId })
  const isEnabled = Boolean(row?.confirmed_at)
  return {
    isAvailable: Boolean(environmentConfig.integrationEncryptionKey),
    isEnabled,
    recoveryCodesLeft: isEnabled ? row.recovery_code_count : 0,
  }
}

// Returns the secret for the authenticator app. Nothing changes at sign-in until confirmTwoStepSetup.
export async function startTwoStepSetup({ businessId, userId, email }) {
  const key = readKey()
  const secret = generateTimeBasedSecret()
  if (!(await saveUnconfirmedTwoStep(pool, { businessId, userId, encryptedSecret: encryptSecret(secret, key) }))) {
    throw new ConflictError(ALREADY_ON_MESSAGE)
  }
  return { secret, authenticatorUri: buildAuthenticatorUri({ secret, accountName: email }) }
}

// The first correct code switches it on. The other sessions end: they signed in without a code.
// Returns { recoveryCodes, endedSessionIds }.
export async function confirmTwoStepSetup({ businessId, userId, currentSessionId, code }) {
  const key = readKey()
  const row = await findTwoStep(pool, { businessId, userId })
  if (!row) {
    throw new ConflictError(SETUP_ENDED_MESSAGE)
  }
  if (row.confirmed_at) {
    throw new ConflictError(ALREADY_ON_MESSAGE)
  }
  const step = findMatchingTimeStep(decryptSecret(row.encrypted_secret, key), code.replace(/\s/g, ''))
  if (step === null) {
    throw new ValidationError(WRONG_CODE_MESSAGE)
  }
  const recoveryCodes = createRecoveryCodes()
  const endedSessionIds = await runInTransaction(async (client) => {
    const isConfirmed = await confirmTwoStep(client, {
      businessId,
      userId,
      encryptedSecret: row.encrypted_secret,
      step,
      recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode),
    })
    if (!isConfirmed) {
      throw new ConflictError(SETUP_ENDED_MESSAGE)
    }
    await recordTwoStepEvent(client, { businessId, userId, action: 'auth.two_step_enabled' })
    return deleteOtherSessionsOfUser(client, { userId, keptSessionId: currentSessionId })
  })
  return { recoveryCodes, endedSessionIds }
}

export async function disableTwoStep({ businessId, userId }) {
  await runInTransaction(async (client) => {
    if (await deleteTwoStep(client, { businessId, userId })) {
      await recordTwoStepEvent(client, { businessId, userId, action: 'auth.two_step_disabled' })
    }
  })
}

// The old codes stop working. Returns the new ones.
export async function renewRecoveryCodes({ businessId, userId }) {
  const recoveryCodes = createRecoveryCodes()
  await runInTransaction(async (client) => {
    if (!(await replaceRecoveryCodes(client, { businessId, userId, recoveryCodeHashes: recoveryCodes.map(hashRecoveryCode) }))) {
      throw new ConflictError(NOT_ON_MESSAGE)
    }
    await recordTwoStepEvent(client, { businessId, userId, action: 'auth.recovery_codes_renewed' })
  })
  return recoveryCodes
}

function recordTwoStepEvent(client, { businessId, userId, action }) {
  return recordAuditEvent(client, { businessId, actorUserId: userId, action, targetType: 'user', targetId: userId })
}

// ---- Sign-in ----

// Called after a correct password. Returns a challenge token when this person also needs a code, otherwise null.
export async function createSignInChallenge({ businessId, userId }) {
  const row = await findTwoStep(pool, { businessId, userId })
  if (!row?.confirmed_at) {
    return null
  }
  const challengeToken = generateSessionToken()
  await insertSignInChallenge(pool, {
    businessId,
    userId,
    tokenHash: hashSessionToken(challengeToken),
    durationSeconds: CHALLENGE_DURATION_SECONDS,
  })
  return challengeToken
}

async function claimCode(client, { businessId, userId, code }) {
  const compactCode = code.replace(/\s/g, '')
  if (!/^\d{6}$/.test(compactCode)) {
    return (await claimRecoveryCode(client, { businessId, userId, codeHash: hashRecoveryCode(compactCode) })) ? 'recovery_code' : null
  }
  const row = await findTwoStep(client, { businessId, userId })
  const step = row ? findMatchingTimeStep(decryptSecret(row.encrypted_secret, readKey()), compactCode) : null
  return step !== null && (await claimTimeStep(client, { businessId, userId, step })) ? 'authenticator' : null
}

// Checks the code, then calls finishSignIn(client, userRow, method) in the same transaction, so a code and a challenge
// are only spent when the person really gets in. A wrong code answers 400 and leaves the challenge open; an ended
// challenge answers 401: back to the password.
export async function completeSignInChallenge({ challengeToken, code }, finishSignIn) {
  const tokenHash = hashSessionToken(challengeToken)
  const userRow = await findOpenSignInChallenge(pool, tokenHash)
  if (!userRow) {
    throw new UnauthenticatedError(CHALLENGE_ENDED_MESSAGE)
  }
  // Counted before the check, so many tries at the same moment cannot pass the limit together.
  const { isAllowed } = await attemptLimiter.consume(`two-step:user:${userRow.id}`, CODE_ATTEMPTS_RULE)
  if (!isAllowed) {
    throw new TooManyAttemptsError(TOO_MANY_CODES_MESSAGE)
  }
  return runInTransaction(async (client) => {
    const method = await claimCode(client, { businessId: userRow.business_id, userId: userRow.id, code })
    if (!method) {
      throw new ValidationError(WRONG_CODE_MESSAGE)
    }
    if (!(await claimSignInChallenge(client, tokenHash))) {
      throw new UnauthenticatedError(CHALLENGE_ENDED_MESSAGE)
    }
    return finishSignIn(client, userRow, method)
  })
}
