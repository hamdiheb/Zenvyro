import express from 'express'
import request from 'supertest'
import { environmentConfig } from '../src/config/environmentConfig.js'
import { buildPoolOptions, createDatabasePool } from '../src/db/databasePool.js'
import { isDatabaseUnavailableError } from '../src/db/databaseErrors.js'
import { errorHandlerMiddleware } from '../src/middleware/errorHandlerMiddleware.js'
import { closeTestDatabase, ownerPool } from './helpers/databaseTestHelper.js'

// The connection pool (#178): limits, timeouts, surviving a broken idle connection, and 503 when it is full.

const TEST_POOL_CONFIG = Object.freeze({
  maximumConnectionCount: 1,
  connectionTimeoutMilliseconds: 100,
  idleTimeoutMilliseconds: 30_000,
  statementTimeoutMilliseconds: 200,
  idleInTransactionTimeoutMilliseconds: 60_000,
  ssl: false,
  applicationName: 'zenvyro-pool-test',
})

const createdPools = []
function createTestPool(overrides = {}) {
  const testPool = createDatabasePool({ poolConfig: { ...TEST_POOL_CONFIG, ...overrides } })
  createdPools.push(testPool)
  return testPool
}

afterAll(async () => {
  await Promise.all(createdPools.map((testPool) => testPool.end().catch(() => {})))
  await closeTestDatabase()
})

describe('pool options', () => {
  it('passes every limit to node-postgres', () => {
    expect(buildPoolOptions('postgres://example', TEST_POOL_CONFIG)).toEqual({
      connectionString: 'postgres://example',
      max: 1,
      connectionTimeoutMillis: 100,
      idleTimeoutMillis: 30_000,
      statement_timeout: 200,
      idle_in_transaction_session_timeout: 60_000,
      ssl: false,
      application_name: 'zenvyro-pool-test',
    })
  })

  it('has finite defaults', () => {
    expect(environmentConfig.databasePool).toMatchObject({
      maximumConnectionCount: 20,
      connectionTimeoutMilliseconds: 5_000,
      statementTimeoutMilliseconds: 30_000,
      idleInTransactionTimeoutMilliseconds: 60_000,
      ssl: false,
    })
  })
})

describe('isDatabaseUnavailableError', () => {
  it.each([
    ['a pool timeout', Object.assign(new Error('timeout exceeded when trying to connect'))],
    ['a refused connection', Object.assign(new Error('connect ECONNREFUSED'), { code: 'ECONNREFUSED' })],
    ['a statement timeout', Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' })],
    ['an admin shutdown', Object.assign(new Error('terminating connection'), { code: '57P01' })],
  ])('is true for %s', (_label, error) => {
    expect(isDatabaseUnavailableError(error)).toBe(true)
  })

  it.each([
    ['a unique violation', Object.assign(new Error('duplicate key'), { code: '23505' })],
    ['a plain bug', new TypeError('x is undefined')],
    ['a non-error', 'oops'],
  ])('is false for %s', (_label, error) => {
    expect(isDatabaseUnavailableError(error)).toBe(false)
  })
})

describe('the pool against the test database', () => {
  it('survives an idle connection being killed, and opens a new one', async () => {
    const testPool = createTestPool({ applicationName: 'zenvyro-pool-kill-test' })
    await testPool.query('SELECT 1')
    expect(testPool.idleCount).toBe(1)

    await ownerPool.query(`SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE application_name = 'zenvyro-pool-kill-test'`)
    // Give the pool time to see the broken connection and emit 'error' (an unhandled one would crash the test run).
    for (let tries = 0; tries < 50 && testPool.idleCount > 0; tries += 1) {
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
    expect(testPool.idleCount).toBe(0)

    const result = await testPool.query('SELECT 1 AS value')
    expect(result.rows[0].value).toBe(1)
  })

  it('cancels a statement that runs past the statement timeout', async () => {
    const testPool = createTestPool()
    await expect(testPool.query('SELECT pg_sleep(2)')).rejects.toMatchObject({ code: '57014' })
  })

  it('answers 503 within the connection timeout when the pool is exhausted', async () => {
    const testPool = createTestPool()
    const heldClient = await testPool.connect()
    try {
      const app = express()
      app.get('/busy', async (_request, response, nextFunction) => {
        try {
          await testPool.query('SELECT 1')
          response.sendStatus(204)
        } catch (error) {
          nextFunction(error)
        }
      })
      app.use(errorHandlerMiddleware)

      const startedAt = Date.now()
      const response = await request(app).get('/busy')
      expect(response.status).toBe(503)
      expect(response.headers['retry-after']).toBe('5')
      expect(Date.now() - startedAt).toBeLessThan(2_000)
    } finally {
      heldClient.release()
    }
  })
})
