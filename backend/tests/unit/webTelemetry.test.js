import express from 'express'
import request from 'supertest'
import { createWebTelemetryRoutes, sanitizeWebTelemetryPayload } from '../../src/routes/webTelemetryRoutes.js'

function buildApp(options) {
  const app = express()
  app.use(express.json())
  app.use('/api/telemetry', createWebTelemetryRoutes(options))
  return app
}

function fakeReceiver() {
  const calls = []
  const fetchFunction = async (url, init) => {
    calls.push({ url, init, body: JSON.parse(init.body) })
    return new Response(null, { status: 202 })
  }
  return { calls, fetchFunction }
}

const PAYLOAD = {
  meta: {
    app: { name: 'zenvyro-web', version: 'abc', environment: 'production' },
    session: { id: 's1', attributes: { country: 'XX' } },
    page: { url: 'https://zenvyro.site/accept-invitation?token=secret#top' },
    user: { email: 'someone@example.com' },
  },
  events: [{ name: 'page_view', domain: 'zenvyro', timestamp: '2026-12-13T10:00:00.000Z' }],
}

describe('POST /api/telemetry/web', () => {
  test('forwards a sanitised payload to the receiver and answers 202', async () => {
    const receiver = fakeReceiver()
    const app = buildApp({ receiverUrl: 'http://alloy:12347/collect', fetchFunction: receiver.fetchFunction })

    const response = await request(app).post('/api/telemetry/web').set('x-vercel-ip-country', 'ES').send(PAYLOAD)

    expect(response.status).toBe(202)
    await new Promise((resolve) => setImmediate(resolve))
    expect(receiver.calls).toHaveLength(1)
    const { url, body } = receiver.calls[0]
    expect(url).toBe('http://alloy:12347/collect')
    expect(body.meta.user).toBeUndefined()
    expect(body.meta.page.url).toBe('https://zenvyro.site/accept-invitation')
    expect(body.meta.session).toEqual({ id: 's1', attributes: { country: 'ES' } })
    expect(body.events).toEqual(PAYLOAD.events)
  })

  test('answers 204 and forwards nothing without a receiver', async () => {
    const receiver = fakeReceiver()
    const app = buildApp({ receiverUrl: '', fetchFunction: receiver.fetchFunction })

    const response = await request(app).post('/api/telemetry/web').send(PAYLOAD)

    expect(response.status).toBe(204)
    expect(receiver.calls).toHaveLength(0)
  })

  test('rejects a body that is not a Faro payload', async () => {
    const receiver = fakeReceiver()
    const app = buildApp({ receiverUrl: 'http://alloy:12347/collect', fetchFunction: receiver.fetchFunction })

    const response = await request(app).post('/api/telemetry/web').send({ events: [] })

    expect(response.status).toBe(400)
    expect(receiver.calls).toHaveLength(0)
  })

  test('still answers 202 when the receiver is down', async () => {
    const app = buildApp({
      receiverUrl: 'http://alloy:12347/collect',
      fetchFunction: async () => { throw new TypeError('fetch failed') },
    })

    const response = await request(app).post('/api/telemetry/web').send(PAYLOAD)

    expect(response.status).toBe(202)
  })
})

describe('sanitizeWebTelemetryPayload', () => {
  test('drops a client-supplied country when the header is missing or malformed', () => {
    expect(sanitizeWebTelemetryPayload(PAYLOAD).meta.session.attributes).toEqual({})
    expect(sanitizeWebTelemetryPayload(PAYLOAD, { countryCode: 'spain' }).meta.session.attributes).toEqual({})
  })
})
