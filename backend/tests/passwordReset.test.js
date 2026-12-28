import request from 'supertest'
import { createHash } from 'node:crypto'
import { pool } from '../src/db/databasePool.js'
import { createApp } from '../src/app.js'
import { environmentConfig } from '../src/config/environmentConfig.js'
import { toJob } from '../src/jobs/jobQueue.js'
import { setEmailTransport, createMemoryEmailTransport } from '../src/email/emailTransport.js'
import { createEmailDeliveryQueue } from '../src/email/emailDeliveryJob.js'
import { EMAIL_DELIVERY_QUEUE_NAME } from '../src/jobs/queueNames.js'
import { createRecordingRealtimePublisher } from './helpers/recordingRealtimePublisher.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'
import { signUpOwner, countSessionsForUser, insertStaffMemberWithSession, TEST_PASSWORD } from './helpers/staffTestHelper.js'

const FORGOT_PATH = '/api/authentication/forgot-password'
const RESET_PATH = '/api/authentication/reset-password'
const SIGN_IN_PATH = '/api/authentication/sign-in'
const FORGOT_MESSAGE = 'If this email has a Zenvyro account, a reset link is on its way.'
const INVALID_RESET_MESSAGE = 'This reset link is invalid, already used or expired. Ask for a new one.'
const NEW_PASSWORD = 'a-brand-new-password'
const SILENT_LOGGER = { info() {}, warn() {}, error() {} }

const realtimePublisher = createRecordingRealtimePublisher()
const app = createApp({ realtimePublisher })
let memoryTransport

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

function askForReset(email) {
  return request(app).post(FORGOT_PATH).send({ email })
}

function reset(token, password = NEW_PASSWORD) {
  return request(app).post(RESET_PATH).send({ token, password })
}

async function readResetJobs() {
  // Only reset emails: sign-up also queues an email verification (#205).
  const result = await pool.query(
    `SELECT * FROM jobs WHERE queue_name = $1 AND payload->>'template' IS DISTINCT FROM 'emailVerification' ORDER BY created_at`,
    [EMAIL_DELIVERY_QUEUE_NAME],
  )
  return result.rows.map(toJob)
}

// Asks for a reset and returns the token from the queued email.
async function askForResetAndReadToken(email) {
  const response = await askForReset(email)
  expect(response.status).toBe(202)
  const jobs = await readResetJobs()
  return jobs.at(-1).payload.data.resetLink.split('#token=')[1]
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
  memoryTransport = createMemoryEmailTransport()
  setEmailTransport(memoryTransport)
  realtimePublisher.publishedEvents.length = 0
})

afterAll(async () => {
  setEmailTransport(null)
  await closeTestDatabase()
})

describe('POST /api/authentication/forgot-password', () => {
  it('queues a reset email with a single-use link and stores only the hash of the token', async () => {
    const owner = await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })

    const response = await askForReset('  Owner@Reset.test ')

    expect(response.status).toBe(202)
    expect(response.body).toEqual({ message: FORGOT_MESSAGE })
    const jobs = await readResetJobs()
    expect(jobs).toHaveLength(1)
    expect(jobs[0].businessId).toBe(owner.businessId)
    expect(jobs[0].payload).toEqual({
      template: 'passwordReset',
      recipient: 'owner@reset.test',
      data: { resetLink: expect.stringMatching(/\/reset-password#token=[\w-]{43}$/), expiresInMinutes: 60 },
    })

    expect(jobs[0].payload.data.resetLink.startsWith(`${environmentConfig.staffAppBaseUrl}/reset-password#`)).toBe(true)
    const token = jobs[0].payload.data.resetLink.split('#token=')[1]
    const stored = await pool.query('SELECT token_hash, user_id FROM password_reset_tokens')
    expect(stored.rows).toEqual([{ token_hash: hashToken(token), user_id: owner.userId }])

    await createEmailDeliveryQueue({ getTransport: () => memoryTransport, logger: SILENT_LOGGER }).handle(jobs[0])
    expect(memoryTransport.sentEmails[0]).toMatchObject({ recipient: 'owner@reset.test', subject: 'Reset your Zenvyro password' })
  })

  it('answers the same for an unknown email and sends nothing', async () => {
    const response = await askForReset('nobody@reset.test')

    expect(response.status).toBe(202)
    expect(response.body).toEqual({ message: FORGOT_MESSAGE })
    expect(await readResetJobs()).toHaveLength(0)
  })

  it('sends nothing for a removed staff member', async () => {
    const owner = await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })
    const agent = await insertStaffMemberWithSession(owner.businessId, { role: 'agent', email: 'gone@reset.test' })
    await pool.query('UPDATE users SET deactivated_at = now() WHERE id = $1', [agent.userId])

    expect((await askForReset('gone@reset.test')).status).toBe(202)
    expect(await readResetJobs()).toHaveLength(0)
  })

  it('answers 202 and sends nothing while email is off', async () => {
    setEmailTransport(null)
    await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })

    expect((await askForReset('owner@reset.test')).status).toBe(202)
    expect(await readResetJobs()).toHaveLength(0)
  })

  it('rejects an invalid email', async () => {
    const response = await askForReset('not-an-email')

    expect(response.status).toBe(400)
    expect(response.body.error).toBe('A valid email is required.')
  })

  it('limits requests for one email to 3 an hour', async () => {
    await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })

    for (let attempt = 1; attempt <= 3; attempt += 1) {
      expect((await askForReset('owner@reset.test')).status).toBe(202)
    }
    expect((await askForReset('OWNER@reset.test')).status).toBe(429)
  })
})

describe('POST /api/authentication/reset-password', () => {
  it('sets the new password, ends every session and closes the live sockets', async () => {
    const owner = await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })
    const token = await askForResetAndReadToken('owner@reset.test')
    expect(await countSessionsForUser(owner.userId)).toBe(1)

    const response = await reset(token)

    expect(response.status).toBe(204)
    expect(await countSessionsForUser(owner.userId)).toBe(0)
    expect(realtimePublisher.publishedEvents).toEqual([
      { type: 'user.sessions_ended', businessId: owner.businessId, userId: owner.userId },
    ])
    expect((await request(app).get('/api/authentication/me').set('Cookie', owner.cookieHeader)).status).toBe(401)
    const oldPasswordSignIn = await request(app).post(SIGN_IN_PATH).send({ email: 'owner@reset.test', password: TEST_PASSWORD })
    expect(oldPasswordSignIn.status).toBe(401)
    const newPasswordSignIn = await request(app).post(SIGN_IN_PATH).send({ email: 'owner@reset.test', password: NEW_PASSWORD })
    expect(newPasswordSignIn.status).toBe(200)
  })

  it('accepts a token once', async () => {
    await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })
    const token = await askForResetAndReadToken('owner@reset.test')

    expect((await reset(token)).status).toBe(204)
    const secondResponse = await reset(token, 'another-password-here')

    expect(secondResponse.status).toBe(400)
    expect(secondResponse.body.error).toBe(INVALID_RESET_MESSAGE)
  })

  it('lets only one of two simultaneous resets with the same token through', async () => {
    await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })
    const token = await askForResetAndReadToken('owner@reset.test')

    const statuses = (await Promise.all([reset(token), reset(token, 'another-password-here')])).map((response) => response.status)

    expect(statuses.sort()).toEqual([204, 400])
  })

  it('makes an older link stop working when a new one is asked for', async () => {
    await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })
    const firstToken = await askForResetAndReadToken('owner@reset.test')
    const secondToken = await askForResetAndReadToken('owner@reset.test')

    expect((await reset(firstToken)).status).toBe(400)
    expect((await reset(secondToken)).status).toBe(204)
  })

  it('refuses an expired token', async () => {
    await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })
    const token = await askForResetAndReadToken('owner@reset.test')
    await pool.query(
      `UPDATE password_reset_tokens SET created_at = now() - interval '2 hours', expires_at = now() - interval '1 hour'`,
    )

    const response = await reset(token)

    expect(response.status).toBe(400)
    expect(response.body.error).toBe(INVALID_RESET_MESSAGE)
  })

  it('refuses an unknown token and a too short password', async () => {
    expect((await reset('x'.repeat(43))).status).toBe(400)

    const shortPasswordResponse = await reset('x'.repeat(43), 'short')
    expect(shortPasswordResponse.status).toBe(400)
    expect(shortPasswordResponse.body.error).toBe('Password must be at least 8 characters.')
  })

  it('changes nothing for a staff member removed after asking', async () => {
    const owner = await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })
    const agent = await insertStaffMemberWithSession(owner.businessId, { role: 'agent', email: 'agent@reset.test' })
    const token = await askForResetAndReadToken('agent@reset.test')
    await pool.query('UPDATE users SET deactivated_at = now() WHERE id = $1', [agent.userId])

    expect((await reset(token)).status).toBe(400)
  })
})
