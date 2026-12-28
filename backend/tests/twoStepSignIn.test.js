import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'
import { TEST_PASSWORD, countSessionsForUser, extractSessionCookieHeader, signUpOwner } from './helpers/staffTestHelper.js'
import { computeTimeBasedCode, readTimeStep } from '../src/utils/timeBasedCode.js'

// Two-step sign-in and the inactivity limit (#162).

const EMAIL = 'owner@twostep.test'

function signIn(password = TEST_PASSWORD) {
  return request(app).post('/api/authentication/sign-in').send({ email: EMAIL, password })
}

function sendCode(challengeToken, code) {
  return request(app).post('/api/authentication/sign-in/code').send({ challengeToken, code })
}

function post(owner, path, body) {
  return request(app).post(`/api/account/two-step/${path}`).set('Cookie', owner.cookieHeader).send(body)
}

// drift 1 gives the next code, because the one used to switch it on works only once.
function codeFor(secret, drift = 0) {
  return computeTimeBasedCode(secret, readTimeStep() + drift)
}

async function createOwnerWithTwoStep() {
  const owner = await signUpOwner({ businessName: 'Two Step Shop', email: EMAIL })
  const setup = await post(owner, 'setup', { password: TEST_PASSWORD })
  const confirmed = await post(owner, 'confirm', { code: codeFor(setup.body.secret) })
  expect(confirmed.status).toBe(200)
  return { ...owner, secret: setup.body.secret, recoveryCodes: confirmed.body.recoveryCodes }
}

beforeAll(prepareTestDatabase)
beforeEach(() => clearTestDatabase())
afterAll(closeTestDatabase)

describe('switching it on', () => {
  it('needs the password and a first correct code, stores nothing readable and ends the other sessions', async () => {
    const owner = await signUpOwner({ businessName: 'Two Step Shop', email: EMAIL })
    await signIn()
    expect((await post(owner, 'setup', { password: 'not-the-password' })).status).toBe(403)

    const setup = await post(owner, 'setup', { password: TEST_PASSWORD })
    expect(setup.status).toBe(200)
    expect(setup.headers['cache-control']).toBe('no-store')
    expect(setup.body.authenticatorUri).toContain(`secret=${setup.body.secret}`)
    // Not on yet: the password alone still signs in.
    expect((await signIn()).body.user).toBeDefined()
    expect((await post(owner, 'confirm', { code: '12ab' })).status).toBe(400)

    const confirmed = await post(owner, 'confirm', { code: codeFor(setup.body.secret) })
    expect(confirmed.status).toBe(200)
    expect(new Set(confirmed.body.recoveryCodes).size).toBe(10)
    expect(await countSessionsForUser(owner.userId)).toBe(1)

    const stored = JSON.stringify((await pool.query('SELECT * FROM user_two_step')).rows)
    expect(stored).not.toContain(setup.body.secret)
    expect(stored).not.toContain(confirmed.body.recoveryCodes[0])
    const account = await request(app).get('/api/account').set('Cookie', owner.cookieHeader)
    expect(account.body.twoStep).toEqual({ isAvailable: true, isEnabled: true, recoveryCodesLeft: 10 })
    expect((await post(owner, 'setup', { password: TEST_PASSWORD })).status).toBe(409)
    const events = await pool.query(`SELECT action FROM audit_log WHERE business_id = $1 AND action LIKE 'auth.two_step%'`, [owner.businessId])
    expect(events.rows).toEqual([{ action: 'auth.two_step_enabled' }])
  })
})

describe('signing in with it on', () => {
  it('gives no session for the password alone, and one for a correct code', async () => {
    const owner = await createOwnerWithTwoStep()
    const first = await signIn()
    expect(first.status).toBe(200)
    expect(first.body).toEqual({ needsCode: true, challengeToken: expect.any(String) })
    expect(extractSessionCookieHeader(first)).toBeNull()
    expect((await signIn('not-the-password')).status).toBe(401)

    const wrong = await sendCode(first.body.challengeToken, 'aaaa-bbbb-cccc-dddd')
    expect(wrong.status).toBe(400)
    expect(extractSessionCookieHeader(wrong)).toBeNull()

    const done = await sendCode(first.body.challengeToken, codeFor(owner.secret, 1))
    expect(done.status).toBe(200)
    expect(done.body.user.id).toBe(owner.userId)
    const currentUser = await request(app).get('/api/authentication/me').set('Cookie', extractSessionCookieHeader(done))
    expect(currentUser.status).toBe(200)
    // The challenge is spent.
    expect((await sendCode(first.body.challengeToken, owner.recoveryCodes[0])).status).toBe(401)
  })

  it('accepts a code once, also for two requests at the same moment', async () => {
    const owner = await createOwnerWithTwoStep()
    const challenges = [(await signIn()).body.challengeToken, (await signIn()).body.challengeToken]
    const code = codeFor(owner.secret, 1)
    const answers = await Promise.all(challenges.map((challengeToken) => sendCode(challengeToken, code)))
    expect(answers.map((answer) => answer.status).sort()).toEqual([200, 400])
  })

  it('accepts each recovery code once, however it is typed', async () => {
    const owner = await createOwnerWithTwoStep()
    const typed = owner.recoveryCodes[0].toUpperCase().replaceAll('-', ' ')
    expect((await sendCode((await signIn()).body.challengeToken, typed)).status).toBe(200)
    expect((await sendCode((await signIn()).body.challengeToken, typed)).status).toBe(400)
    const account = await request(app).get('/api/account').set('Cookie', owner.cookieHeader)
    expect(account.body.twoStep.recoveryCodesLeft).toBe(9)
  })

  it('stops after 10 tries, even with new challenges and then the right code', async () => {
    const owner = await createOwnerWithTwoStep()
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect((await sendCode((await signIn()).body.challengeToken, 'wrong-code')).status).toBe(400)
    }
    expect((await sendCode((await signIn()).body.challengeToken, owner.recoveryCodes[0])).status).toBe(429)
  })

  it('refuses an expired challenge and one from before a password change', async () => {
    const owner = await createOwnerWithTwoStep()
    const expired = (await signIn()).body.challengeToken
    await pool.query(`UPDATE sign_in_challenges SET created_at = now() - interval '1 hour', expires_at = now() - interval '1 second'`)
    expect((await sendCode(expired, owner.recoveryCodes[0])).status).toBe(401)

    const open = (await signIn()).body.challengeToken
    await request(app)
      .post('/api/account/password')
      .set('Cookie', owner.cookieHeader)
      .send({ currentPassword: TEST_PASSWORD, newPassword: 'another-long-password' })
    expect((await sendCode(open, owner.recoveryCodes[0])).status).toBe(401)
  })
})

describe('changing it later', () => {
  it('replaces the recovery codes and switches off, both with the password', async () => {
    const owner = await createOwnerWithTwoStep()
    expect((await post(owner, 'recovery-codes', { password: 'not-the-password' })).status).toBe(403)
    const renewed = await post(owner, 'recovery-codes', { password: TEST_PASSWORD })
    expect(renewed.body.recoveryCodes).toHaveLength(10)
    const { challengeToken } = (await signIn()).body
    expect((await sendCode(challengeToken, owner.recoveryCodes[1])).status).toBe(400)
    expect((await sendCode(challengeToken, renewed.body.recoveryCodes[1])).status).toBe(200)

    expect((await post(owner, 'turn-off', { password: 'not-the-password' })).status).toBe(403)
    expect((await post(owner, 'turn-off', { password: TEST_PASSWORD })).status).toBe(204)
    expect((await signIn()).body.user.id).toBe(owner.userId)
  })
})

describe('sessions nobody uses', () => {
  it('ends a session after 24 hours without a request, and lists it no more', async () => {
    const owner = await signUpOwner({ businessName: 'Idle Shop', email: EMAIL })
    const other = extractSessionCookieHeader(await signIn())
    const readMe = () => request(app).get('/api/authentication/me').set('Cookie', owner.cookieHeader)
    const setLastSeen = (age) => pool.query(`UPDATE sessions SET last_seen_at = now() - $1::interval WHERE id = $2`, [age, sessionId])
    const sessionId = (await request(app).get('/api/account/sessions').set('Cookie', owner.cookieHeader)).body.sessions.find((session) => session.isCurrent).id

    await setLastSeen('23 hours 50 minutes')
    expect((await readMe()).status).toBe(200)
    // That request counted as use, so the clock started again.
    expect((await readMe()).status).toBe(200)

    await setLastSeen('24 hours 1 minute')
    const { body } = await request(app).get('/api/account/sessions').set('Cookie', other)
    expect(body.sessions).toHaveLength(1)
    expect((await readMe()).status).toBe(401)
  })
})

describe('new passwords', () => {
  it('refuses a common or too long password on every route that sets one', async () => {
    const owner = await signUpOwner({ businessName: 'Rules Shop', email: EMAIL })
    for (const password of ['Password123!', 'é'.repeat(37)]) {
      const answers = await Promise.all([
        request(app).post('/api/authentication/sign-up').send({ businessName: 'New Shop', name: 'New', email: 'new@twostep.test', password }),
        request(app).post('/api/authentication/accept-invitation').send({ token: 'some-token', name: 'New', password }),
        request(app).post('/api/authentication/reset-password').send({ token: 'some-token', password }),
        request(app).post('/api/account/password').set('Cookie', owner.cookieHeader).send({ currentPassword: TEST_PASSWORD, newPassword: password }),
      ])
      for (const answer of answers) {
        expect(answer.status).toBe(400)
        expect(answer.body.error).toMatch(/too common|too long/)
      }
    }
  })
})
