import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'

// GET and PATCH /api/business (#199): owners and admins see their business and its widget key, and rename it.
// Allowed widget websites and widget key rotation (#202).

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

async function readWidgetKey(businessId) {
  const result = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [businessId])
  return result.rows[0].widget_key
}

describe('GET /api/business', () => {
  it('returns the business and its widget key to owners and admins', async () => {
    const { businessId, owner, admin } = await createBusinessWithStaff('profile')
    const widgetKey = await readWidgetKey(businessId)

    for (const manager of [owner, admin]) {
      const response = await request(app).get('/api/business').set('Cookie', manager.cookieHeader)
      expect(response.status).toBe(200)
      expect(response.body.business).toEqual({
        id: businessId,
        name: 'profile Shop',
        slug: expect.any(String),
        widgetKey,
        allowedWidgetOrigins: [],
        privacyNoticeUrl: null,
        previousWidgetKeyExpiresAt: null,
        isOwnerEmailVerified: true,
      })
    }
  })

  it('is refused to agents and to visitors without a session', async () => {
    const { agent } = await createBusinessWithStaff('agents')
    expect((await request(app).get('/api/business').set('Cookie', agent.cookieHeader)).status).toBe(403)
    expect((await request(app).get('/api/business')).status).toBe(401)
  })

  it('only ever shows the caller\'s own business', async () => {
    const first = await createBusinessWithStaff('first')
    const second = await createBusinessWithStaff('second')
    const response = await request(app).get('/api/business').set('Cookie', second.owner.cookieHeader)
    expect(response.body.business.id).toBe(second.businessId)
    expect(response.body.business.widgetKey).not.toBe(await readWidgetKey(first.businessId))
  })
})

describe('PATCH /api/business', () => {
  it('renames the business and keeps the slug and widget key', async () => {
    const { businessId, admin } = await createBusinessWithStaff('rename')
    const before = await request(app).get('/api/business').set('Cookie', admin.cookieHeader)

    const response = await request(app).patch('/api/business').set('Cookie', admin.cookieHeader).send({ name: '  New Name Ltd  ', widgetKey: 'wk_hijack' })

    expect(response.status).toBe(200)
    expect(response.body.business).toEqual({ ...before.body.business, name: 'New Name Ltd' })
    expect(await readWidgetKey(businessId)).toBe(before.body.business.widgetKey)
  })

  it('rejects a name that is too short or too long', async () => {
    const { owner } = await createBusinessWithStaff('badname')
    expect((await request(app).patch('/api/business').set('Cookie', owner.cookieHeader).send({ name: 'x' })).status).toBe(400)
    expect((await request(app).patch('/api/business').set('Cookie', owner.cookieHeader).send({ name: 'x'.repeat(121) })).status).toBe(400)
    expect((await request(app).patch('/api/business').set('Cookie', owner.cookieHeader).send({})).status).toBe(400)
  })

  it('is refused to agents', async () => {
    const { agent } = await createBusinessWithStaff('agentrename')
    expect((await request(app).patch('/api/business').set('Cookie', agent.cookieHeader).send({ name: 'Taken Over' })).status).toBe(403)
  })
})

const WIDGET_SESSIONS_PATH = '/api/widget/sessions'

function patchBusiness(manager, body) {
  return request(app).patch('/api/business').set('Cookie', manager.cookieHeader).send(body)
}

function startWidgetSession(body) {
  return request(app).post(WIDGET_SESSIONS_PATH).send(body)
}

describe('allowed widget websites (#202)', () => {
  it('stores the list normalised and without duplicates, and leaves the name alone', async () => {
    const { admin } = await createBusinessWithStaff('origins')

    const response = await patchBusiness(admin, {
      allowedWidgetOrigins: ['https://Shop.Example/', 'https://shop.example', 'http://localhost:3000', 'https://shop.example:443'],
    })

    expect(response.status).toBe(200)
    expect(response.body.business.allowedWidgetOrigins).toEqual(['https://shop.example', 'http://localhost:3000'])
    expect(response.body.business.name).toBe('origins Shop')
  })

  it.each([
    ['a path', 'https://shop.example/contact'],
    ['no scheme', 'shop.example'],
    ['another scheme', 'ftp://shop.example'],
    ['a query', 'https://shop.example/?a=1'],
    ['not text', 42],
  ])('rejects an address with %s', async (_description, originText) => {
    const { owner } = await createBusinessWithStaff('badorigin')
    const response = await patchBusiness(owner, { allowedWidgetOrigins: [originText] })
    expect(response.status).toBe(400)
  })

  it('rejects more than 20 websites and a list that is not a list', async () => {
    const { owner } = await createBusinessWithStaff('manyorigins')
    const tooMany = Array.from({ length: 21 }, (_unused, index) => `https://site${index}.example`)
    expect((await patchBusiness(owner, { allowedWidgetOrigins: tooMany })).status).toBe(400)
    expect((await patchBusiness(owner, { allowedWidgetOrigins: 'https://shop.example' })).status).toBe(400)
  })

  it('lets the widget start only on a listed website once the list is set', async () => {
    const { businessId, owner } = await createBusinessWithStaff('guard')
    const widgetKey = await readWidgetKey(businessId)
    // An empty list allows every website.
    expect((await startWidgetSession({ widgetKey, embedOrigin: 'https://anywhere.example' })).status).toBe(201)

    await patchBusiness(owner, { allowedWidgetOrigins: ['https://shop.example'] })

    expect((await startWidgetSession({ widgetKey, embedOrigin: 'https://shop.example' })).status).toBe(201)
    expect((await startWidgetSession({ widgetKey, embedOrigin: 'https://SHOP.example/' })).status).toBe(201)
    const refused = await startWidgetSession({ widgetKey, embedOrigin: 'https://copycat.example' })
    expect(refused.status).toBe(403)
    expect(refused.body.error).toBe('This chat is not available on this website.')
    // Embedded but the website could not be read.
    expect((await startWidgetSession({ widgetKey, embedOrigin: '' })).status).toBe(403)
    // Opened directly, not embedded (for example the dashboard's test chat).
    expect((await startWidgetSession({ widgetKey })).status).toBe(201)
  })
})

describe('POST /api/business/widget-key/rotate (#202)', () => {
  it('gives a new key and keeps the old one working for 7 days', async () => {
    const { businessId, admin } = await createBusinessWithStaff('rotate')
    const oldWidgetKey = await readWidgetKey(businessId)

    const response = await request(app).post('/api/business/widget-key/rotate').set('Cookie', admin.cookieHeader)

    expect(response.status).toBe(200)
    const { widgetKey: newWidgetKey, previousWidgetKeyExpiresAt } = response.body.business
    expect(newWidgetKey).toMatch(/^wk_[0-9a-f]{32}$/)
    expect(newWidgetKey).not.toBe(oldWidgetKey)
    const graceDays = (new Date(previousWidgetKeyExpiresAt) - Date.now()) / (24 * 60 * 60 * 1000)
    expect(graceDays).toBeGreaterThan(6.9)
    expect(graceDays).toBeLessThan(7.1)
    expect(JSON.stringify(response.body)).not.toContain(oldWidgetKey)

    expect((await startWidgetSession({ widgetKey: newWidgetKey })).status).toBe(201)
    expect((await startWidgetSession({ widgetKey: oldWidgetKey })).status).toBe(201)
  })

  it('stops the old key once the grace period is over, and a second rotation drops the first old key', async () => {
    const { businessId, owner } = await createBusinessWithStaff('expire')
    const firstWidgetKey = await readWidgetKey(businessId)
    const rotatePath = '/api/business/widget-key/rotate'

    await request(app).post(rotatePath).set('Cookie', owner.cookieHeader)
    await pool.query(`UPDATE businesses SET previous_widget_key_expires_at = now() - interval '1 minute' WHERE id = $1`, [businessId])
    expect((await startWidgetSession({ widgetKey: firstWidgetKey })).status).toBe(401)
    const afterExpiry = await request(app).get('/api/business').set('Cookie', owner.cookieHeader)
    expect(afterExpiry.body.business.previousWidgetKeyExpiresAt).toBeNull()

    const secondWidgetKey = await readWidgetKey(businessId)
    await request(app).post(rotatePath).set('Cookie', owner.cookieHeader)
    expect((await startWidgetSession({ widgetKey: secondWidgetKey })).status).toBe(201)
    expect((await startWidgetSession({ widgetKey: firstWidgetKey })).status).toBe(401)
  })

  it('is refused to agents', async () => {
    const { agent } = await createBusinessWithStaff('agentrotate')
    expect((await request(app).post('/api/business/widget-key/rotate').set('Cookie', agent.cookieHeader)).status).toBe(403)
  })
})

describe('privacy notice in the chat (#209)', () => {
  const readWidgetSettings = (query) => request(app).get('/api/widget/settings').query(query)

  it('is saved, shown to visitors before a session, and removed again', async () => {
    const { businessId, admin } = await createBusinessWithStaff('privacy')
    const widgetKey = await readWidgetKey(businessId)
    expect((await readWidgetSettings({ widgetKey })).body).toMatchObject({ business: { name: 'privacy Shop', privacyNoticeUrl: null } })

    const saved = await patchBusiness(admin, { privacyNoticeUrl: ' https://Shop.example/privacy?lang=es ' })
    expect(saved.status).toBe(200)
    expect(saved.body.business.privacyNoticeUrl).toBe('https://shop.example/privacy?lang=es')
    // Another change leaves it alone.
    await patchBusiness(admin, { name: 'Renamed Shop' })
    expect((await readWidgetSettings({ widgetKey })).body).toMatchObject({
      business: { name: 'Renamed Shop', privacyNoticeUrl: 'https://shop.example/privacy?lang=es' },
    })

    expect((await patchBusiness(admin, { privacyNoticeUrl: '' })).body.business.privacyNoticeUrl).toBeNull()
    await patchBusiness(admin, { privacyNoticeUrl: 'https://shop.example/privacy' })
    expect((await patchBusiness(admin, { privacyNoticeUrl: null })).body.business.privacyNoticeUrl).toBeNull()
  })

  it.each([
    'http://shop.example/privacy',
    'javascript:alert(1)',
    'shop.example/privacy',
    'https://user:secret@shop.example/',
    `https://shop.example/${'x'.repeat(500)}`,
    42,
  ])('refuses %p', async (privacyNoticeUrl) => {
    const { owner } = await createBusinessWithStaff('badprivacy')
    expect((await patchBusiness(owner, { privacyNoticeUrl })).status).toBe(400)
  })

  it('is refused to agents, and the settings follow the same rules as a new chat', async () => {
    const { businessId, admin, agent } = await createBusinessWithStaff('privacyrules')
    const widgetKey = await readWidgetKey(businessId)
    expect((await patchBusiness(agent, { privacyNoticeUrl: 'https://shop.example/privacy' })).status).toBe(403)

    await patchBusiness(admin, { allowedWidgetOrigins: ['https://shop.example'] })
    expect((await readWidgetSettings({ widgetKey, embedOrigin: 'https://shop.example' })).status).toBe(200)
    expect((await readWidgetSettings({ widgetKey, embedOrigin: 'https://other.example' })).status).toBe(403)
    expect((await readWidgetSettings({ widgetKey: `wk_${'0'.repeat(32)}` })).status).toBe(401)
    expect((await readWidgetSettings({ widgetKey: 'nope' })).status).toBe(400)
  })
})
