import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { setEmailTransport, createMemoryEmailTransport } from '../src/email/emailTransport.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'
import {
  TEST_PASSWORD,
  countSessionsForUser,
  extractSessionCookieHeader,
  signUpOwner,
} from './helpers/staffTestHelper.js'

// Account settings (#206): name, email change with re-verification, password change, own sessions.

const ACCOUNT_PATH = '/api/account'
const CONFIRM_PATH = '/api/authentication/confirm-email-change'
const NEW_PASSWORD = 'another-long-password'
const LAPTOP_USER_AGENT = 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0'
const PHONE_USER_AGENT = 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/605.1'

async function signIn({ email, password = TEST_PASSWORD, userAgent = LAPTOP_USER_AGENT }) {
  const response = await request(app)
    .post('/api/authentication/sign-in')
    .set('User-Agent', userAgent)
    .send({ email, password })
  return { response, cookieHeader: extractSessionCookieHeader(response) }
}

// An owner signed in twice: a laptop and a phone.
async function createOwnerOnTwoDevices(slug) {
  const owner = await signUpOwner({ businessName: `${slug} Shop`, email: `owner@${slug}.test` })
  const laptop = await signIn({ email: `owner@${slug}.test` })
  const phone = await signIn({ email: `owner@${slug}.test`, userAgent: PHONE_USER_AGENT })
  return { ...owner, email: `owner@${slug}.test`, laptop: laptop.cookieHeader, phone: phone.cookieHeader }
}

async function readEmailJobs(template) {
  const result = await pool.query(
    `SELECT payload FROM jobs WHERE queue_name = 'email_delivery' AND payload->>'template' = $1 ORDER BY id`,
    [template],
  )
  return result.rows.map((row) => row.payload)
}

async function readLatestEmailChangeToken() {
  const jobs = await readEmailJobs('emailChange')
  return jobs.at(-1).data.confirmationLink.split('#token=')[1]
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
  setEmailTransport(null)
})

afterAll(async () => {
  setEmailTransport(null)
  await closeTestDatabase()
})

describe('PATCH /api/account (name)', () => {
  it('changes the name of the signed-in person only', async () => {
    const owner = await signUpOwner({ businessName: 'Name Shop', email: 'owner@name.test' })

    const response = await request(app).patch(ACCOUNT_PATH).set('Cookie', owner.cookieHeader).send({ name: '  Ola New  ' })

    expect(response.status).toBe(200)
    expect(response.body.user).toMatchObject({ id: owner.userId, name: 'Ola New', email: 'owner@name.test' })
    const meResponse = await request(app).get('/api/authentication/me').set('Cookie', owner.cookieHeader)
    expect(meResponse.body.user.name).toBe('Ola New')
  })

  it('refuses an empty or too long name, and anyone signed out', async () => {
    const owner = await signUpOwner({ businessName: 'Bad Name Shop', email: 'owner@badname.test' })

    for (const name of ['   ', 'x'.repeat(121)]) {
      const response = await request(app).patch(ACCOUNT_PATH).set('Cookie', owner.cookieHeader).send({ name })
      expect(response.status).toBe(400)
    }
    expect((await request(app).patch(ACCOUNT_PATH).send({ name: 'Nobody' })).status).toBe(401)
  })
})

describe('POST /api/account/password', () => {
  it('needs the current password, then ends the other sessions but keeps this one', async () => {
    const owner = await createOwnerOnTwoDevices('pw')

    const wrongResponse = await request(app)
      .post(`${ACCOUNT_PATH}/password`)
      .set('Cookie', owner.laptop)
      .send({ currentPassword: 'not-the-password', newPassword: NEW_PASSWORD })
    expect(wrongResponse.status).toBe(403)
    expect(await countSessionsForUser(owner.userId)).toBe(3)

    const response = await request(app)
      .post(`${ACCOUNT_PATH}/password`)
      .set('Cookie', owner.laptop)
      .send({ currentPassword: TEST_PASSWORD, newPassword: NEW_PASSWORD })

    expect(response.status).toBe(200)
    expect(response.body.endedSessionCount).toBe(2)
    expect((await request(app).get('/api/authentication/me').set('Cookie', owner.laptop)).status).toBe(200)
    expect((await request(app).get('/api/authentication/me').set('Cookie', owner.phone)).status).toBe(401)
    expect((await signIn({ email: owner.email })).response.status).toBe(401)
    expect((await signIn({ email: owner.email, password: NEW_PASSWORD })).response.status).toBe(200)
  })

  it('refuses a new password that is too short or too long', async () => {
    const owner = await signUpOwner({ businessName: 'Short Shop', email: 'owner@short.test' })
    for (const newPassword of ['short', 'x'.repeat(73)]) {
      const response = await request(app)
        .post(`${ACCOUNT_PATH}/password`)
        .set('Cookie', owner.cookieHeader)
        .send({ currentPassword: TEST_PASSWORD, newPassword })
      expect(response.status).toBe(400)
    }
  })
})

describe('sessions', () => {
  it('lists the person\'s own live sessions with the device and marks the current one', async () => {
    const owner = await createOwnerOnTwoDevices('list')
    const otherOwner = await createOwnerOnTwoDevices('other')

    const response = await request(app).get(`${ACCOUNT_PATH}/sessions`).set('Cookie', owner.laptop)

    expect(response.status).toBe(200)
    expect(response.body.sessions).toHaveLength(3)
    const current = response.body.sessions.filter((session) => session.isCurrent)
    expect(current).toEqual([expect.objectContaining({ userAgent: LAPTOP_USER_AGENT })])
    expect(response.body.sessions.map((session) => session.userAgent)).toContain(PHONE_USER_AGENT)
    expect(JSON.stringify(response.body)).not.toContain('token')
    expect(JSON.stringify(response.body)).not.toContain(otherOwner.userId)
  })

  it('ends one other session, never the current one or someone else\'s', async () => {
    const owner = await createOwnerOnTwoDevices('one')
    const otherOwner = await createOwnerOnTwoDevices('notmine')
    const sessions = (await request(app).get(`${ACCOUNT_PATH}/sessions`).set('Cookie', owner.laptop)).body.sessions
    const currentSession = sessions.find((session) => session.isCurrent)
    const phoneSession = sessions.find((session) => session.userAgent === PHONE_USER_AGENT)
    const otherSessions = (await request(app).get(`${ACCOUNT_PATH}/sessions`).set('Cookie', otherOwner.laptop)).body.sessions

    const currentResponse = await request(app).delete(`${ACCOUNT_PATH}/sessions/${currentSession.id}`).set('Cookie', owner.laptop)
    expect(currentResponse.status).toBe(400)
    const foreignResponse = await request(app).delete(`${ACCOUNT_PATH}/sessions/${otherSessions[0].id}`).set('Cookie', owner.laptop)
    expect(foreignResponse.status).toBe(404)
    expect(await countSessionsForUser(otherOwner.userId)).toBe(3)

    const response = await request(app).delete(`${ACCOUNT_PATH}/sessions/${phoneSession.id}`).set('Cookie', owner.laptop)
    expect(response.status).toBe(204)
    expect((await request(app).get('/api/authentication/me').set('Cookie', owner.phone)).status).toBe(401)
    expect((await request(app).get('/api/authentication/me').set('Cookie', owner.laptop)).status).toBe(200)
    expect((await request(app).delete(`${ACCOUNT_PATH}/sessions/not-a-uuid`).set('Cookie', owner.laptop)).status).toBe(404)
  })

  it('signs out every other session at once', async () => {
    const owner = await createOwnerOnTwoDevices('others')

    const response = await request(app).delete(`${ACCOUNT_PATH}/sessions`).set('Cookie', owner.phone)

    expect(response.status).toBe(200)
    expect(response.body.endedSessionCount).toBe(2)
    expect(await countSessionsForUser(owner.userId)).toBe(1)
    expect((await request(app).get('/api/authentication/me').set('Cookie', owner.phone)).status).toBe(200)
  })
})

describe('email change with email on', () => {
  beforeEach(() => {
    setEmailTransport(createMemoryEmailTransport())
  })

  async function signUpVerifiedOwner(slug) {
    const owner = await signUpOwner({ businessName: `${slug} Shop`, email: `owner@${slug}.test` })
    await pool.query('UPDATE users SET email_verified_at = now() WHERE id = $1', [owner.userId])
    return owner
  }

  it('keeps the old email until the link sent to the new one is used, then tells the old address', async () => {
    const owner = await signUpVerifiedOwner('move')

    const response = await request(app)
      .post(`${ACCOUNT_PATH}/email-change`)
      .set('Cookie', owner.cookieHeader)
      .send({ email: '  New@Move.TEST ', password: TEST_PASSWORD })

    expect(response.status).toBe(202)
    expect(response.body.pendingEmail).toEqual({ email: 'new@move.test' })
    const changeJobs = await readEmailJobs('emailChange')
    expect(changeJobs).toEqual([
      {
        template: 'emailChange',
        recipient: 'new@move.test',
        data: {
          confirmationLink: expect.stringMatching(/\/confirm-email-change#token=[\w-]{43}$/),
          newEmail: 'new@move.test',
          expiresInHours: 24,
        },
      },
    ])
    const accountResponse = await request(app).get(ACCOUNT_PATH).set('Cookie', owner.cookieHeader)
    expect(accountResponse.body.user.email).toBe('owner@move.test')
    expect(accountResponse.body.pendingEmail).toMatchObject({ email: 'new@move.test' })

    const confirmResponse = await request(app).post(CONFIRM_PATH).send({ token: await readLatestEmailChangeToken() })

    expect(confirmResponse.status).toBe(200)
    expect(confirmResponse.body).toEqual({ email: 'new@move.test' })
    const meResponse = await request(app).get('/api/authentication/me').set('Cookie', owner.cookieHeader)
    expect(meResponse.body.user.email).toBe('new@move.test')
    expect(meResponse.body.user.emailVerifiedAt).not.toBeNull()
    expect((await request(app).get(ACCOUNT_PATH).set('Cookie', owner.cookieHeader)).body.pendingEmail).toBeNull()
    expect(await readEmailJobs('emailChanged')).toEqual([
      {
        template: 'emailChanged',
        recipient: 'owner@move.test',
        data: { newEmail: 'new@move.test', resetLink: expect.stringMatching(/\/forgot-password$/) },
      },
    ])
    expect((await signIn({ email: 'new@move.test' })).response.status).toBe(200)
    expect((await signIn({ email: 'owner@move.test' })).response.status).toBe(401)
  })

  it('works once, and only the newest link works', async () => {
    const owner = await signUpVerifiedOwner('once')
    const send = (email) =>
      request(app).post(`${ACCOUNT_PATH}/email-change`).set('Cookie', owner.cookieHeader).send({ email, password: TEST_PASSWORD })

    await send('first@once.test')
    const firstToken = await readLatestEmailChangeToken()
    await send('second@once.test')
    const secondToken = await readLatestEmailChangeToken()

    expect((await request(app).post(CONFIRM_PATH).send({ token: firstToken })).status).toBe(400)
    expect((await request(app).post(CONFIRM_PATH).send({ token: secondToken })).status).toBe(200)
    expect((await request(app).post(CONFIRM_PATH).send({ token: secondToken })).status).toBe(400)
    expect((await request(app).post(CONFIRM_PATH).send({})).status).toBe(400)
  })

  it('can be cancelled, so the link stops working', async () => {
    const owner = await signUpVerifiedOwner('undo')
    await request(app)
      .post(`${ACCOUNT_PATH}/email-change`)
      .set('Cookie', owner.cookieHeader)
      .send({ email: 'oops@undo.test', password: TEST_PASSWORD })
    const token = await readLatestEmailChangeToken()

    expect((await request(app).delete(`${ACCOUNT_PATH}/email-change`).set('Cookie', owner.cookieHeader)).status).toBe(204)

    expect((await request(app).post(CONFIRM_PATH).send({ token })).status).toBe(400)
    expect((await request(app).get(ACCOUNT_PATH).set('Cookie', owner.cookieHeader)).body.pendingEmail).toBeNull()
  })

  it('refuses a wrong password, the same address and an address another account uses', async () => {
    const owner = await signUpVerifiedOwner('guard')
    await signUpOwner({ businessName: 'Taken Shop', email: 'owner@taken.test' })
    const send = (body) => request(app).post(`${ACCOUNT_PATH}/email-change`).set('Cookie', owner.cookieHeader).send(body)

    expect((await send({ email: 'new@guard.test', password: 'wrong-password' })).status).toBe(403)
    expect((await send({ email: 'owner@guard.test', password: TEST_PASSWORD })).status).toBe(400)
    expect((await send({ email: 'owner@taken.test', password: TEST_PASSWORD })).status).toBe(409)
    expect((await send({ email: 'not-an-email', password: TEST_PASSWORD })).status).toBe(400)
    expect(await readEmailJobs('emailChange')).toEqual([])
  })

  it('refuses the link when the address was taken after it was sent', async () => {
    const owner = await signUpVerifiedOwner('race')
    await request(app)
      .post(`${ACCOUNT_PATH}/email-change`)
      .set('Cookie', owner.cookieHeader)
      .send({ email: 'wanted@race.test', password: TEST_PASSWORD })
    const token = await readLatestEmailChangeToken()
    await signUpOwner({ businessName: 'Faster Shop', email: 'wanted@race.test' })

    const response = await request(app).post(CONFIRM_PATH).send({ token })

    expect(response.status).toBe(409)
    const meResponse = await request(app).get('/api/authentication/me').set('Cookie', owner.cookieHeader)
    expect(meResponse.body.user.email).toBe('owner@race.test')
  })
})

describe('email change with email off', () => {
  it('changes the address at once, since no link could arrive', async () => {
    const owner = await signUpOwner({ businessName: 'Dev Shop', email: 'owner@dev.test' })

    const response = await request(app)
      .post(`${ACCOUNT_PATH}/email-change`)
      .set('Cookie', owner.cookieHeader)
      .send({ email: 'renamed@dev.test', password: TEST_PASSWORD })

    expect(response.status).toBe(200)
    expect(response.body.user.email).toBe('renamed@dev.test')
    expect(await readEmailJobs('emailChange')).toEqual([])
  })
})
