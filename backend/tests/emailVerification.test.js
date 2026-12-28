import request from 'supertest'
import { createHash } from 'node:crypto'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { setEmailTransport, createMemoryEmailTransport } from '../src/email/emailTransport.js'
import { createWorkspaceDeletionQueue } from '../src/jobs/workspaceDeletionJob.js'
import { WORKSPACE_DELETION_QUEUE_NAME } from '../src/jobs/queueNames.js'
import { TEST_PASSWORD, extractSessionCookieHeader, insertStaffMemberWithSession, signUpOwner } from './helpers/staffTestHelper.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'

// Email verification (#205): a new owner confirms their email; until then the widget and AI mode stay off, and
// a sign-up never confirmed is deleted after 7 days.

const SILENT_LOGGER = { info() {}, warn() {}, error() {} }
const WORKSPACE_NOT_VERIFIED_MESSAGE =
  "Confirm the owner's email address first. Until then the chat widget and AI replies stay off."

function hashToken(token) {
  return createHash('sha256').update(token).digest('hex')
}

async function readVerificationJobs() {
  const result = await pool.query(
    `SELECT business_id, payload FROM jobs
     WHERE queue_name = 'email_delivery' AND payload->>'template' = 'emailVerification'
     ORDER BY id`,
  )
  return result.rows
}

async function readLatestVerificationToken() {
  const jobs = await readVerificationJobs()
  return jobs.at(-1).payload.data.verificationLink.split('#token=')[1]
}

async function readWidgetKey(businessId) {
  const result = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [businessId])
  return result.rows[0].widget_key
}

async function startWidgetSession(businessId) {
  return request(app)
    .post('/api/widget/sessions')
    .send({ widgetKey: await readWidgetKey(businessId), name: 'Visitor', email: 'visitor@example.com' })
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
  setEmailTransport(createMemoryEmailTransport())
})

afterAll(async () => {
  setEmailTransport(null)
  await closeTestDatabase()
})

describe('sign-up with email on', () => {
  it('answers a new and a known email exactly the same, and signs nobody in (#153)', async () => {
    const body = { businessName: 'Fresh Shop', name: 'Olivia Owner', email: 'owner@fresh.test', password: TEST_PASSWORD }
    const first = await request(app).post('/api/authentication/sign-up').send(body)
    const second = await request(app)
      .post('/api/authentication/sign-up')
      .send({ ...body, businessName: 'Someone Else', email: 'OWNER@fresh.test', password: 'another-long-password' })

    expect(first.status).toBe(202)
    expect([second.status, second.body]).toEqual([first.status, first.body])
    expect(first.headers['set-cookie']).toBeUndefined()
    expect(second.headers['set-cookie']).toBeUndefined()

    const businesses = await pool.query('SELECT name FROM businesses')
    expect(businesses.rows).toEqual([{ name: 'Fresh Shop' }])
    const emails = await pool.query("SELECT payload->>'template' AS template, payload->>'recipient' AS recipient FROM jobs WHERE queue_name = 'email_delivery' ORDER BY id")
    expect(emails.rows).toEqual([
      { template: 'emailVerification', recipient: 'owner@fresh.test' },
      { template: 'accountExists', recipient: 'owner@fresh.test' },
    ])
    // The first password still works, the second one never did.
    const signIn = (password) => request(app).post('/api/authentication/sign-in').send({ email: body.email, password })
    expect((await signIn(TEST_PASSWORD)).status).toBe(200)
    expect((await signIn('another-long-password')).status).toBe(401)
  })

  it('starts unverified, emails a 24-hour link and keeps the widget and AI mode off', async () => {
    const owner = await signUpOwner({ businessName: 'Fresh Shop', email: 'owner@fresh.test' })

    const meResponse = await request(app).get('/api/authentication/me').set('Cookie', owner.cookieHeader)
    expect(meResponse.body.user.emailVerifiedAt).toBeNull()

    const jobs = await readVerificationJobs()
    expect(jobs).toHaveLength(1)
    expect(jobs[0].business_id).toBe(owner.businessId)
    expect(jobs[0].payload).toEqual({
      template: 'emailVerification',
      recipient: 'owner@fresh.test',
      data: {
        verificationLink: expect.stringMatching(/\/verify-email#token=[\w-]{43}$/),
        expiresInHours: 24,
        deleteAfterDays: 7,
      },
    })
    const token = await readLatestVerificationToken()
    const stored = await pool.query('SELECT token_hash, user_id FROM email_verification_tokens')
    expect(stored.rows).toEqual([{ token_hash: hashToken(token), user_id: owner.userId }])

    const widgetResponse = await startWidgetSession(owner.businessId)
    expect(widgetResponse.status).toBe(403)

    const settingsResponse = await request(app).get('/api/business-settings/ai').set('Cookie', owner.cookieHeader)
    const aiModeResponse = await request(app)
      .put('/api/business-settings/ai')
      .set('Cookie', owner.cookieHeader)
      .send({ ...settingsResponse.body.settings, defaultMode: 'ai' })
    expect(aiModeResponse.status).toBe(403)
    expect(aiModeResponse.body.error).toBe(WORKSPACE_NOT_VERIFIED_MESSAGE)

    const profile = await request(app).get('/api/business').set('Cookie', owner.cookieHeader)
    expect(profile.body.business.isOwnerEmailVerified).toBe(false)
  })

  it('verifies once with the link, then turns the widget and AI mode on', async () => {
    const owner = await signUpOwner({ businessName: 'Fresh Shop', email: 'owner@fresh.test' })
    const token = await readLatestVerificationToken()

    const verifyResponse = await request(app).post('/api/authentication/verify-email').send({ token })
    expect(verifyResponse.status).toBe(200)
    expect(verifyResponse.body.emailVerifiedAt).toEqual(expect.any(String))

    const again = await request(app).post('/api/authentication/verify-email').send({ token })
    expect(again.status).toBe(400)
    const meResponse = await request(app).get('/api/authentication/me').set('Cookie', owner.cookieHeader)
    expect(meResponse.body.user.emailVerifiedAt).toEqual(verifyResponse.body.emailVerifiedAt)
    expect((await startWidgetSession(owner.businessId)).status).toBe(201)

    const settingsResponse = await request(app).get('/api/business-settings/ai').set('Cookie', owner.cookieHeader)
    const aiModeResponse = await request(app)
      .put('/api/business-settings/ai')
      .set('Cookie', owner.cookieHeader)
      .send({ ...settingsResponse.body.settings, defaultMode: 'ai' })
    expect(aiModeResponse.status).toBe(200)
  })

  it('refuses hand-to-AI on a conversation while the owner is unverified', async () => {
    const owner = await signUpOwner({ businessName: 'Fresh Shop', email: 'owner@fresh.test' })
    const customerId = (
      await pool.query(`INSERT INTO customers (business_id, name) VALUES ($1, 'Buyer') RETURNING id`, [owner.businessId])
    ).rows[0].id
    const conversationId = (
      await pool.query(
        `INSERT INTO conversations (business_id, customer_id, mode, assigned_agent_id) VALUES ($1, $2, 'human', $3) RETURNING id`,
        [owner.businessId, customerId, owner.userId],
      )
    ).rows[0].id

    const response = await request(app).post(`/api/conversations/${conversationId}/hand-to-ai`).set('Cookie', owner.cookieHeader)

    expect(response.status).toBe(403)
    expect(response.body.error).toBe(WORKSPACE_NOT_VERIFIED_MESSAGE)
  })

  it('rejects an unknown token', async () => {
    const response = await request(app).post('/api/authentication/verify-email').send({ token: 'x'.repeat(43) })
    expect(response.status).toBe(400)
    expect((await request(app).post('/api/authentication/verify-email').send({})).status).toBe(400)
  })
})

describe('POST /api/authentication/verification-email', () => {
  it('sends a new link that replaces the old one', async () => {
    const owner = await signUpOwner({ businessName: 'Fresh Shop', email: 'owner@fresh.test' })
    const firstToken = await readLatestVerificationToken()

    const response = await request(app).post('/api/authentication/verification-email').set('Cookie', owner.cookieHeader)

    expect(response.status).toBe(202)
    const secondToken = await readLatestVerificationToken()
    expect(secondToken).not.toBe(firstToken)
    expect((await request(app).post('/api/authentication/verify-email').send({ token: firstToken })).status).toBe(400)
    expect((await request(app).post('/api/authentication/verify-email').send({ token: secondToken })).status).toBe(200)
  })

  it('answers 409 once verified, 503 while email is off and 401 without a session', async () => {
    const owner = await signUpOwner({ businessName: 'Fresh Shop', email: 'owner@fresh.test' })

    setEmailTransport(null)
    expect((await request(app).post('/api/authentication/verification-email').set('Cookie', owner.cookieHeader)).status).toBe(503)
    setEmailTransport(createMemoryEmailTransport())

    await request(app).post('/api/authentication/verify-email').send({ token: await readLatestVerificationToken() })
    expect((await request(app).post('/api/authentication/verification-email').set('Cookie', owner.cookieHeader)).status).toBe(409)
    expect((await request(app).post('/api/authentication/verification-email')).status).toBe(401)
  })
})

describe('other ways an address is proven', () => {
  it('counts an accepted emailed invitation as verified', async () => {
    const owner = await signUpOwner({ businessName: 'Team Shop', email: 'owner@team.test' })
    const inviteResponse = await request(app)
      .post('/api/users/invitations')
      .set('Cookie', owner.cookieHeader)
      .send({ email: 'agent@team.test', role: 'agent' })
    expect(inviteResponse.status).toBe(201)
    const invitationJob = await pool.query(
      `SELECT payload FROM jobs WHERE queue_name = 'email_delivery' AND payload->>'template' = 'invitation'`,
    )
    const invitationToken = invitationJob.rows[0].payload.data.invitationLink.split('#token=')[1]

    const acceptResponse = await request(app)
      .post('/api/authentication/accept-invitation')
      .send({ token: invitationToken, name: 'Agent Ana', password: TEST_PASSWORD })

    expect(acceptResponse.status).toBe(201)
    expect(acceptResponse.body.user.emailVerifiedAt).toEqual(expect.any(String))
    const meResponse = await request(app).get('/api/authentication/me').set('Cookie', extractSessionCookieHeader(acceptResponse))
    expect(meResponse.body.user.emailVerifiedAt).toEqual(expect.any(String))
  })

  it('counts a password reset as verified', async () => {
    const owner = await signUpOwner({ businessName: 'Reset Shop', email: 'owner@reset.test' })
    await request(app).post('/api/authentication/forgot-password').send({ email: 'owner@reset.test' })
    const resetJob = await pool.query(
      `SELECT payload FROM jobs WHERE queue_name = 'email_delivery' AND payload->>'template' = 'passwordReset'`,
    )
    const resetToken = resetJob.rows[0].payload.data.resetLink.split('#token=')[1]

    const resetResponse = await request(app)
      .post('/api/authentication/reset-password')
      .send({ token: resetToken, password: 'a-brand-new-password' })

    expect(resetResponse.status).toBe(204)
    const userRow = await pool.query('SELECT email_verified_at FROM users WHERE id = $1', [owner.userId])
    expect(userRow.rows[0].email_verified_at).not.toBeNull()
  })

  it('verifies at once while email is off, because no link could arrive', async () => {
    setEmailTransport(null)
    const owner = await signUpOwner({ businessName: 'Offline Shop', email: 'owner@offline.test' })

    const meResponse = await request(app).get('/api/authentication/me').set('Cookie', owner.cookieHeader)
    expect(meResponse.body.user.emailVerifiedAt).toEqual(expect.any(String))
    expect(await readVerificationJobs()).toHaveLength(0)
    expect((await startWidgetSession(owner.businessId)).status).toBe(201)
  })
})

describe('unverified sign-ups', () => {
  it('are deleted with their workspace after 7 days, which frees the email', async () => {
    const stale = await signUpOwner({ businessName: 'Stale Shop', email: 'owner@stale.test' })
    const recent = await signUpOwner({ businessName: 'Recent Shop', email: 'owner@recent.test' })
    const verified = await signUpOwner({ businessName: 'Old Verified Shop', email: 'owner@verified.test' })
    await insertStaffMemberWithSession(verified.businessId, { role: 'agent', email: 'agent@verified.test' })
    await pool.query(`UPDATE users SET created_at = now() - interval '8 days' WHERE business_id = ANY($1)`, [
      [stale.businessId, verified.businessId],
    ])
    await pool.query(`UPDATE users SET email_verified_at = now() WHERE id = $1`, [verified.userId])
    const queue = createWorkspaceDeletionQueue({ logger: SILENT_LOGGER })

    await queue.sweep()
    const jobs = await pool.query('SELECT id, payload FROM jobs WHERE queue_name = $1', [WORKSPACE_DELETION_QUEUE_NAME])
    expect(jobs.rows.map((row) => row.payload.businessId)).toEqual([stale.businessId])
    await queue.handle({ id: jobs.rows[0].id, payload: jobs.rows[0].payload })

    const remaining = await pool.query('SELECT id FROM businesses ORDER BY name')
    expect(remaining.rows.map((row) => row.id).sort()).toEqual([recent.businessId, verified.businessId].sort())
    const audit = await pool.query(
      'SELECT action, details FROM data_request_audit_log WHERE business_id = $1 ORDER BY id',
      [stale.businessId],
    )
    expect(audit.rows.map((row) => row.action)).toEqual(['workspace_deletion_scheduled', 'workspace_deleted'])
    expect(audit.rows[0].details.reason).toBe('email_not_verified')

    const signUpAgain = await request(app)
      .post('/api/authentication/sign-up')
      .send({ businessName: 'Real Shop', name: 'Real Owner', email: 'owner@stale.test', password: TEST_PASSWORD })
    expect(signUpAgain.status).toBe(202)
  })
})
