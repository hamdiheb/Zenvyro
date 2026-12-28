import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'

// The setup checklist on the server (#241), and the install ping of the widget.

let shop
let widgetKey

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('setup')
  widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])).rows[0].widget_key
})
afterAll(closeTestDatabase)

const read = async (person = shop.owner) =>
  (await request(app).get('/api/onboarding').set('Cookie', person.cookieHeader)).body.onboarding
const dismiss = (person, body) => request(app).put('/api/onboarding/dismissal').set('Cookie', person.cookieHeader).send(body)
const loadWidget = (query = {}) => request(app).get('/api/widget/settings').query({ widgetKey, ...query })

describe('the steps', () => {
  it('follow what the business really has, and never another business', async () => {
    const other = await createBusinessWithStaff('other')
    expect((await read()).steps).toEqual({ brandVoice: false, rule: false, article: false, widget: false, teammate: true })

    const created = await request(app)
      .post('/api/business-rules')
      .set('Cookie', shop.owner.cookieHeader)
      .send({ title: 'No promises', description: 'Never promise a delivery date.' })
    expect(created.status).toBe(201)
    await pool.query("UPDATE business_ai_settings SET brand_voice_guidelines = 'Warm and short.' WHERE business_id = $1", [shop.businessId])
    await loadWidget({ embedOrigin: 'https://shop.example' })

    expect((await read(shop.agent)).steps).toMatchObject({ brandVoice: true, rule: true, article: false, widget: true })
    expect((await read(other.owner)).steps).toMatchObject({ rule: false, widget: false })
  })

  it('counts only active people as teammates', async () => {
    await pool.query("UPDATE users SET deactivated_at = now() WHERE business_id = $1 AND role <> 'owner'", [shop.businessId])
    expect((await read()).steps.teammate).toBe(false)
  })

  it('needs a session', async () => {
    expect((await request(app).get('/api/onboarding')).status).toBe(401)
  })
})

describe('the install ping', () => {
  it('ignores the test chat, a developer computer and a website that is not allowed', async () => {
    await pool.query("UPDATE businesses SET allowed_widget_origins = '{https://shop.example,http://localhost:3000}' WHERE id = $1", [shop.businessId])
    expect((await loadWidget()).status).toBe(200)
    expect((await loadWidget({ embedOrigin: 'http://localhost:3000' })).status).toBe(200)
    expect((await loadWidget({ embedOrigin: 'https://elsewhere.example' })).status).toBe(403)
    expect((await read()).widget).toEqual({ firstSeenAt: null, lastSeenAt: null, origin: null })
  })

  it('remembers the website, and writes at most once an hour', async () => {
    await loadWidget({ embedOrigin: 'https://shop.example' })
    const first = (await read()).widget
    expect(first).toMatchObject({ origin: 'https://shop.example', firstSeenAt: expect.any(String) })

    await loadWidget({ embedOrigin: 'https://www.shop.example' })
    expect((await read()).widget).toEqual(first)

    await pool.query("UPDATE onboarding_state SET widget_first_seen_at = now() - interval '2 hours', widget_last_seen_at = now() - interval '2 hours'")
    await loadWidget({ embedOrigin: 'https://www.shop.example' })
    const later = (await read()).widget
    expect(later.origin).toBe('https://www.shop.example')
    expect(new Date(later.lastSeenAt) - new Date(later.firstSeenAt)).toBeGreaterThan(3_600_000)
  })

  it('counts a website whose address the browser hides', async () => {
    await loadWidget({ embedOrigin: '' })
    expect(await read()).toMatchObject({ steps: { widget: true }, widget: { origin: null } })
  })
})

describe('dismissing the checklist', () => {
  it('counts for the whole team, can be undone, and keeps the install', async () => {
    await loadWidget({ embedOrigin: 'https://shop.example' })
    expect((await dismiss(shop.admin, { isDismissed: true })).body.onboarding.isDismissed).toBe(true)
    expect(await read(shop.agent)).toMatchObject({ isDismissed: true, steps: { widget: true } })
    expect((await dismiss(shop.owner, { isDismissed: false })).body.onboarding.isDismissed).toBe(false)
  })

  it('is for owners and admins, with a true or false value', async () => {
    expect((await dismiss(shop.agent, { isDismissed: true })).status).toBe(403)
    expect((await dismiss(shop.owner, { isDismissed: 'yes' })).status).toBe(400)
    expect((await dismiss(shop.owner)).status).toBe(400)
  })
})
