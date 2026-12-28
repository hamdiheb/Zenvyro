import express from 'express'
import request from 'supertest'
import { jest } from '@jest/globals'
import { app } from '../helpers/testApp.js'
import { requestIdMiddleware } from '../../src/middleware/requestIdMiddleware.js'
import { errorHandlerMiddleware } from '../../src/middleware/errorHandlerMiddleware.js'
import * as domainErrors from '../../src/shared/errors.js'

const SECRET_BODY_VALUE = 'super-secret-password'
const SECRET_TOKEN_VALUE = 'raw-bearer-token-value'
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/

// A small app with the real middleware, so failures can be triggered without a database.
function buildFailingApp() {
  const failingApp = express()
  failingApp.use(requestIdMiddleware)
  failingApp.use(express.json())

  failingApp.post('/staff-failure', (request) => {
    request.authenticatedUser = { id: 'user-1', businessId: 'business-1' }
    const databaseError = new Error('duplicate key value violates unique constraint "customers_identity"')
    databaseError.code = '23505'
    databaseError.constraint = 'customers_identity'
    databaseError.detail = 'Key (email)=(visitor@example.com) already exists.'
    throw databaseError
  })

  failingApp.post('/widget-failure', (request) => {
    request.widgetSession = { business_id: 'business-2', customer_id: 'customer-2' }
    throw new domainErrors.OperationFailedError('Your message could not be sent. Please try again.', {
      cause: new Error('connection terminated'),
    })
  })

  failingApp.get('/not-found', () => {
    throw new domainErrors.NotFoundError('Conversation not found.')
  })

  failingApp.get('/domain-error/:className', (request) => {
    throw new domainErrors[request.params.className]('A safe message.')
  })

  failingApp.use(errorHandlerMiddleware)
  return failingApp
}

function readLoggedEntry(consoleErrorSpy) {
  expect(consoleErrorSpy).toHaveBeenCalledTimes(1)
  return JSON.parse(consoleErrorSpy.mock.calls[0][0])
}

describe('request id', () => {
  it('generates an id and returns it in the X-Request-Id header', async () => {
    const response = await request(app).get('/api/does-not-exist')

    expect(response.status).toBe(404)
    expect(response.headers['x-request-id']).toMatch(UUID_PATTERN)
  })

  it('keeps a safe incoming X-Request-Id', async () => {
    const response = await request(app).get('/api/does-not-exist').set('X-Request-Id', 'lb-abc.123_xyz')

    expect(response.headers['x-request-id']).toBe('lb-abc.123_xyz')
  })

  it('replaces an incoming X-Request-Id that could inject text into logs', async () => {
    const response = await request(app).get('/api/does-not-exist').set('X-Request-Id', 'abc" injected="1')

    expect(response.headers['x-request-id']).toMatch(UUID_PATTERN)
  })

  it('exposes the header to browser scripts through CORS', async () => {
    const response = await request(app).get('/api/does-not-exist').set('Origin', 'http://localhost:5173')

    expect(response.headers['access-control-expose-headers']).toContain('X-Request-Id')
  })
})

describe('HTTP status of domain errors (#182)', () => {
  const STATUS_BY_CLASS_NAME = {
    ValidationError: 400,
    UnauthenticatedError: 401,
    ForbiddenError: 403,
    NotFoundError: 404,
    ConflictError: 409,
    RuleViolationError: 422,
    TooManyAttemptsError: 429,
    OperationFailedError: 500,
    UnavailableError: 503,
  }

  it('covers every domain error', () => {
    const { DomainError } = domainErrors
    const classNames = Object.keys(domainErrors).filter((name) => domainErrors[name].prototype instanceof DomainError)
    expect(classNames.sort()).toEqual(Object.keys(STATUS_BY_CLASS_NAME).sort())
  })

  it.each(Object.entries(STATUS_BY_CLASS_NAME))('%s becomes %i', async (className, expectedStatus) => {
    const consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
    const response = await request(buildFailingApp()).get(`/domain-error/${className}`)
    consoleErrorSpy.mockRestore()

    expect(response.status).toBe(expectedStatus)
    expect(response.body.error).toBe('A safe message.')
  })
})

describe('errorHandlerMiddleware', () => {
  let consoleErrorSpy

  beforeEach(() => {
    consoleErrorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
  })

  afterEach(() => {
    consoleErrorSpy.mockRestore()
  })

  it('returns a generic 500 with the request id and logs the full context', async () => {
    const response = await request(buildFailingApp())
      .post('/staff-failure?token=query-secret')
      .set('Authorization', `Bearer ${SECRET_TOKEN_VALUE}`)
      .set('Cookie', `zenvyro_session=${SECRET_TOKEN_VALUE}`)
      .send({ password: SECRET_BODY_VALUE })

    expect(response.status).toBe(500)
    expect(response.body).toEqual({
      error: 'Something went wrong. Please try again.',
      requestId: response.headers['x-request-id'],
    })

    const loggedEntry = readLoggedEntry(consoleErrorSpy)
    expect(loggedEntry).toMatchObject({
      level: 'error',
      requestId: response.headers['x-request-id'],
      method: 'POST',
      path: '/staff-failure',
      businessId: 'business-1',
      userId: 'user-1',
      error: { code: '23505', constraint: 'customers_identity' },
    })
    expect(loggedEntry.error.stack).toContain('errorHandler.test.js')
  })

  it('never logs the body, query string, cookies, token or pg detail', async () => {
    await request(buildFailingApp())
      .post('/staff-failure?token=query-secret')
      .set('Authorization', `Bearer ${SECRET_TOKEN_VALUE}`)
      .set('Cookie', `zenvyro_session=${SECRET_TOKEN_VALUE}`)
      .send({ password: SECRET_BODY_VALUE })

    const loggedLine = consoleErrorSpy.mock.calls[0][0]
    expect(loggedLine).not.toContain(SECRET_BODY_VALUE)
    expect(loggedLine).not.toContain(SECRET_TOKEN_VALUE)
    expect(loggedLine).not.toContain('query-secret')
    expect(loggedLine).not.toContain('visitor@example.com')
  })

  it('logs the cause of a wrapped 500 with the widget business and keeps its safe message', async () => {
    const response = await request(buildFailingApp()).post('/widget-failure')

    expect(response.status).toBe(500)
    expect(response.body).toEqual({
      error: 'Your message could not be sent. Please try again.',
      requestId: response.headers['x-request-id'],
    })

    const loggedEntry = readLoggedEntry(consoleErrorSpy)
    expect(loggedEntry).toMatchObject({
      businessId: 'business-2',
      customerId: 'customer-2',
      error: { name: 'OperationFailedError', cause: { message: 'connection terminated' } },
    })
    expect(loggedEntry.error.cause.stack).toContain('errorHandler.test.js')
  })

  it('does not log expected 4xx errors or add a request id to their body', async () => {
    const response = await request(buildFailingApp()).get('/not-found')

    expect(response.status).toBe(404)
    expect(response.body).toEqual({ error: 'Conversation not found.' })
    expect(consoleErrorSpy).not.toHaveBeenCalled()
  })
})
