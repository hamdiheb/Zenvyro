import { afterAll, beforeAll, describe, expect, it } from '@jest/globals'
import request from 'supertest'
import { closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { app } from './helpers/testApp.js'

// #156: every API response carries the security headers, errors included.
beforeAll(prepareTestDatabase)

afterAll(closeTestDatabase)

describe('security headers (#156)', () => {
  it.each([
    ['a staff route without a session', '/api/authentication/me', 401],
    ['an unknown route', '/api/does-not-exist', 404],
    ['a health check', '/health/live', 200],
  ])('sends them on %s', async (_name, path, expectedStatus) => {
    const response = await request(app).get(path)

    expect(response.status).toBe(expectedStatus)
    expect(response.headers).not.toHaveProperty('x-powered-by')
    expect(response.headers).toMatchObject({
      'content-security-policy': "default-src 'none';frame-ancestors 'none'",
      'x-frame-options': 'DENY',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'no-referrer',
      'strict-transport-security': 'max-age=63072000',
    })
  })

  it('still lets any website read the public widget API', async () => {
    const response = await request(app)
      .options('/api/widget/sessions')
      .set('Origin', 'https://shop.example')
      .set('Access-Control-Request-Method', 'POST')

    expect(response.status).toBe(204)
    expect(response.headers['access-control-allow-origin']).toBe('https://shop.example')
  })
})
