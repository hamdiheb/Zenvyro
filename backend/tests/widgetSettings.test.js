import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'

// How the widget looks and behaves (#208): saved by owners and admins, served to the widget.

const PATH = '/api/business/widget-settings'
const ALL_DAYS = Object.fromEntries(
  ['monday', 'tuesday', 'wednesday', 'thursday', 'friday', 'saturday', 'sunday'].map((day) => [day, { open: '00:00', close: '23:59' }]),
)
const SETTINGS = {
  brandColor: '#0A7D5A',
  position: 'left',
  greeting: 'Hello! Ask us anything.',
  launcherText: 'Need help?',
  replyTimeText: 'We reply within the hour',
  requireName: false,
  requireEmail: false,
  offlineMessage: 'We are away. Leave a message and we will write back.',
  timezone: 'Europe/Madrid',
  businessHours: null,
  showOnlineStatus: true,
  emailReplies: false,
  showHelpCenter: true,
}

let shop
let widgetKey

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('look')
  widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])).rows[0].widget_key
})
afterAll(closeTestDatabase)

const save = (person, body) => request(app).put(PATH).set('Cookie', person.cookieHeader).send(body)
const readWidget = async () => (await request(app).get('/api/widget/settings').query({ widgetKey })).body.widget
const makeStaffInactive = () => pool.query("UPDATE sessions SET last_seen_at = now() - interval '2 hours'")

describe('saving the widget settings', () => {
  it('starts with defaults, and keeps what an owner or an admin saves, with the colour in lower case', async () => {
    const first = await request(app).get(PATH).set('Cookie', shop.owner.cookieHeader)
    expect(first.body.settings).toMatchObject({ brandColor: null, position: 'right', greeting: null, timezone: 'UTC', showOnlineStatus: true })

    expect((await save(shop.owner, SETTINGS)).body.settings).toEqual({ ...SETTINGS, brandColor: '#0a7d5a' })
    const hours = { ...ALL_DAYS, sunday: null }
    expect((await save(shop.admin, { ...SETTINGS, businessHours: hours })).status).toBe(200)
    expect((await request(app).get(PATH).set('Cookie', shop.owner.cookieHeader)).body.settings.businessHours).toEqual(hours)
  })

  it('turns an empty text back into the default, and refuses what makes no sense', async () => {
    const cleared = await save(shop.owner, { ...SETTINGS, greeting: '   ', launcherText: null })
    expect(cleared.body.settings).toMatchObject({ greeting: null, launcherText: null })

    const bad = [
      { brandColor: 'red' }, { brandColor: '#fff' }, { position: 'top' }, { greeting: 'x'.repeat(301) }, { launcherText: 'x'.repeat(41) },
      { replyTimeText: 5 }, { timezone: 'Mars/Olympus' }, { timezone: '' }, { requireName: 'yes' }, { businessHours: { monday: { open: '10:00', close: '09:00' } } },
      { colour: '#000000' },
    ]
    for (const change of bad) {
      expect((await save(shop.owner, { ...SETTINGS, ...change })).status).toBe(400)
    }
    expect((await save(shop.owner, [])).status).toBe(400)
  })

  it('is for owners and admins only, and per business', async () => {
    expect((await save(shop.agent, SETTINGS)).status).toBe(403)
    expect((await request(app).get(PATH).set('Cookie', shop.agent.cookieHeader)).status).toBe(403)
    expect((await request(app).get(PATH)).status).toBe(401)
    const other = await createBusinessWithStaff('other')
    await save(shop.owner, SETTINGS)
    expect((await request(app).get(PATH).set('Cookie', other.owner.cookieHeader)).body.settings.greeting).toBeNull()
  })
})

describe('what the widget gets', () => {
  it('gets the look, and no hours or time zone', async () => {
    await save(shop.owner, { ...SETTINGS, businessHours: ALL_DAYS })
    const widget = await readWidget()
    expect(widget).toEqual({
      brandColor: '#0a7d5a',
      position: 'left',
      greeting: SETTINGS.greeting,
      launcherText: SETTINGS.launcherText,
      replyTimeText: SETTINGS.replyTimeText,
      requireName: false,
      requireEmail: false,
      offlineMessage: null,
      showOnlineStatus: true,
      emailReplies: false,
      showHelpCenter: true,
      isOnline: true,
    })
  })

  it('shows the offline message, and promises no reply time, when nobody is there', async () => {
    await save(shop.owner, SETTINGS)
    await makeStaffInactive()
    expect(await readWidget()).toMatchObject({ isOnline: false, offlineMessage: SETTINGS.offlineMessage, replyTimeText: null })
  })

  it('is offline outside the business hours, even with someone signed in', async () => {
    const everyDayClosed = Object.fromEntries(Object.keys(ALL_DAYS).map((day) => [day, null]))
    await save(shop.owner, { ...SETTINGS, businessHours: everyDayClosed })
    expect(await readWidget()).toMatchObject({ isOnline: false, offlineMessage: SETTINGS.offlineMessage })
  })

  it('has no customised look without settings, and no reply time that is not promised', async () => {
    expect(await readWidget()).toMatchObject({ brandColor: null, position: 'right', greeting: null, replyTimeText: null, isOnline: true })
  })

  it('makes the name and the email required on the server too', async () => {
    await save(shop.owner, { ...SETTINGS, requireName: true, requireEmail: true })
    const start = (body) => request(app).post('/api/widget/sessions').send({ widgetKey, ...body })
    expect((await start({})).status).toBe(400)
    expect((await start({ name: 'Riley' })).status).toBe(400)
    expect((await start({ email: 'riley@example.test' })).body.error).toMatch(/name/)
    expect((await start({ name: 'Riley', email: 'riley@example.test' })).status).toBe(201)
  })
})
