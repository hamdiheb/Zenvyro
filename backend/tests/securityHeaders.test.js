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

describe('writes from another website (#170)', () => {
  it.each([
    ['post', '/api/authentication/sign-out'],
    ['patch', '/api/business'],
    ['put', '/api/business-settings'],
    ['delete', '/api/users/00000000-0000-4000-8000-000000000000'],
  ])('refuses %s %s with a foreign Origin', async (method, path) => {
    const response = await request(app)[method](path).set('Origin', 'https://other-site.example').send({})

    expect(response.status).toBe(403)
  })

  it.each([['the staff app', 'http://localhost:5173'], ['no Origin header', null]])('lets %s through to the session check', async (_name, origin) => {
    const pendingRequest = request(app).patch('/api/business')
    if (origin) pendingRequest.set('Origin', origin)
    const response = await pendingRequest.send({})

    expect(response.status).toBe(401)
  })

  it('still lets a visitor write from any website', async () => {
    const response = await request(app).post('/api/widget/sessions').set('Origin', 'https://shop.example').send({})

    expect(response.status).toBe(400)
  })
})
