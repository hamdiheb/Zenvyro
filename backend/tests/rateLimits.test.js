import request from 'supertest'
import bcrypt from 'bcrypt'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { signUpOwner, TEST_PASSWORD } from './helpers/staffTestHelper.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'
import { createPostgresRateLimiter } from '../src/rateLimiting/postgresRateLimiter.js'

// Rate limits on the public routes (#145): a 429 with Retry-After on each, counted per real client IP.

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

const pause = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds))

// Sends the same request `count` times from one IP and returns the last response.
async function sendRepeatedly(count, buildRequest) {
  let response
  for (let index = 0; index < count; index += 1) {
    response = await buildRequest(index)
  }
  return response
}

function expectRateLimited(response) {
  expect(response.status).toBe(429)
  expect(Number(response.headers['retry-after'])).toBeGreaterThan(0)
  expect(response.body.error).toMatch(/Too many/)
}

describe('sign-in', () => {
  it('locks an account for a while after 5 wrong passwords, even with the right one, and not other accounts', async () => {
    await signUpOwner({ businessName: 'Locked', email: 'locked@example.com' })
    await signUpOwner({ businessName: 'Other', email: 'other@example.com' })
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const response = await request(app)
        .post('/api/authentication/sign-in')
        .set('X-Forwarded-For', `198.51.100.${attempt + 1}`)
        .send({ email: 'locked@example.com', password: 'wrong-password' })
      expect(response.status).toBe(401)
      // Failures are counted after the answer is sent.
      await pause(30)
    }

    expectRateLimited(
      await request(app).post('/api/authentication/sign-in').send({ email: 'LOCKED@example.com', password: TEST_PASSWORD }),
    )
    const otherResponse = await request(app).post('/api/authentication/sign-in').send({ email: 'other@example.com', password: TEST_PASSWORD })
    expect(otherResponse.status).toBe(200)
  })

  it('does not count successful sign-ins towards the lockout', async () => {
    await signUpOwner({ businessName: 'Busy', email: 'busy@example.com' })
    const response = await sendRepeatedly(7, async () => {
      const signInResponse = await request(app).post('/api/authentication/sign-in').send({ email: 'busy@example.com', password: TEST_PASSWORD })
      await pause(10)
      return signInResponse
    })
    expect(response.status).toBe(200)
  })

  it('allows 50 attempts per 15 minutes from one IP, then 429; another IP is not affected', async () => {
    const lastAllowed = await sendRepeatedly(50, (index) =>
      request(app).post('/api/authentication/sign-in').set('X-Forwarded-For', '203.0.113.50').send({ email: `nobody${index}@example.com`, password: 'x' }),
    )
    expect(lastAllowed.status).toBe(401)
    expectRateLimited(
      await request(app).post('/api/authentication/sign-in').set('X-Forwarded-For', '203.0.113.50').send({ email: 'n@example.com', password: 'x' }),
    )
    const otherIp = await request(app).post('/api/authentication/sign-in').set('X-Forwarded-For', '203.0.113.51').send({ email: 'n@example.com', password: 'x' })
    expect(otherIp.status).toBe(401)
  })
})

describe('sign-up and accept-invitation', () => {
  it('allows 10 sign-ups per hour from one IP', async () => {
    await sendRepeatedly(10, () => request(app).post('/api/authentication/sign-up').set('X-Forwarded-For', '203.0.113.10').send({}))
    expectRateLimited(await request(app).post('/api/authentication/sign-up').set('X-Forwarded-For', '203.0.113.10').send({}))
  })

  it('allows 20 invitation attempts per 15 minutes from one IP', async () => {
    await sendRepeatedly(20, () => request(app).post('/api/authentication/accept-invitation').set('X-Forwarded-For', '203.0.113.20').send({}))
    expectRateLimited(await request(app).post('/api/authentication/accept-invitation').set('X-Forwarded-For', '203.0.113.20').send({}))
  })
})

describe('widget', () => {
  it('allows 30 new chat sessions per 10 minutes from one IP', async () => {
    await sendRepeatedly(30, () => request(app).post('/api/widget/sessions').set('X-Forwarded-For', '203.0.113.30').send({ widgetKey: 'wk_unknown' }))
    expectRateLimited(await request(app).post('/api/widget/sessions').set('X-Forwarded-For', '203.0.113.30').send({ widgetKey: 'wk_unknown' }))
  })

  it('allows 30 messages per minute in one chat session', async () => {
    const { businessId } = await signUpOwner({ businessName: 'Chatty', email: 'chatty@example.com' })
    const keyResult = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [businessId])
    const sessionResponse = await request(app).post('/api/widget/sessions').send({ widgetKey: keyResult.rows[0].widget_key })
    expect(sessionResponse.status).toBe(201)
    const authorization = `Bearer ${sessionResponse.body.sessionToken}`

    // Empty bodies fail validation, which runs after the limit, so they still count.
    await sendRepeatedly(30, () => request(app).post('/api/widget/messages').set('Authorization', authorization).send({}))
    expectRateLimited(await request(app).post('/api/widget/messages').set('Authorization', authorization).send({ body: 'Hello' }))
  })
})

describe('the limiter itself', () => {
  it('allows the request when the database cannot answer', async () => {
    const brokenPool = { query: async () => { throw new Error('database down') } }
    const limiter = createPostgresRateLimiter({ pool: brokenPool, logger: { warn() {} } })
    const rule = { limit: 1, windowMilliseconds: 60_000 }
    expect((await limiter.consume('key', rule)).isAllowed).toBe(true)
    expect((await limiter.check('key', rule)).isAllowed).toBe(true)
  })

  it('stores no raw key', async () => {
    const limiter = createPostgresRateLimiter()
    await limiter.consume('sign-in:email-failures:someone@example.com', { limit: 5, windowMilliseconds: 60_000 })
    const result = await pool.query('SELECT key_hash FROM rate_limit_counters')
    expect(result.rows).toHaveLength(1)
    expect(result.rows[0].key_hash).toMatch(/^[0-9a-f]{64}$/)
  })
})

describe('password hashing', () => {
  it('runs off the event loop, so other work keeps running during sign-ins', async () => {
    let longestTimerDelay = 0
    let lastTick = Date.now()
    const timer = setInterval(() => {
      const now = Date.now()
      longestTimerDelay = Math.max(longestTimerDelay, now - lastTick - 5)
      lastTick = now
    }, 5)
    await Promise.all(Array.from({ length: 4 }, () => bcrypt.hash('a password', 11)))
    clearInterval(timer)
    expect(longestTimerDelay).toBeLessThan(100)
  })
})
