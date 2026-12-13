import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'

// GET and PATCH /api/business (#199): owners and admins see their business and its widget key, and rename it.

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
      expect(response.body.business).toEqual({ id: businessId, name: 'profile Shop', slug: expect.any(String), widgetKey })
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
