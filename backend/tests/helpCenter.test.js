import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { app } from './helpers/testApp.js'

// The help tab of the chat (#228): public articles only, and only while the business shows the tab.

const HELP_PATH = '/api/widget/help-articles'
let shop
let widgetKey

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createShop('help-center')
  widgetKey = shop.widgetKey
})
afterAll(closeTestDatabase)

async function createShop(name) {
  const business = await createBusinessWithStaff(name)
  await pool.query('UPDATE users SET email_verified_at = now()')
  await pool.query('INSERT INTO widget_settings (business_id, show_help_center) VALUES ($1, true)', [business.businessId])
  const { rows } = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [business.businessId])
  return { ...business, widgetKey: rows[0].widget_key }
}

async function addArticle(fields, owner = shop.owner) {
  const response = await request(app)
    .post('/api/knowledge-articles')
    .set('Cookie', owner.cookieHeader)
    .send({ body: 'Thirty days.', ...fields })
    .expect(201)
  return response.body.article
}

const read = (path, query = {}) => request(app).get(path).query({ widgetKey, ...query })
const readTitles = async (query, language = 'en') =>
  (await read(HELP_PATH, query).set('Accept-Language', language).expect(200)).body.articles.map((article) => article.title)

describe('help center', () => {
  it('lists the public articles, the visitor language first, and never the internal ones', async () => {
    const internal = await addArticle({ title: 'Internal margins' })
    expect(internal.isPublic).toBe(false)
    await addArticle({ title: 'Returns', isPublic: true })
    await addArticle({ title: 'Devoluciones', language: 'es', isPublic: true })
    expect(await readTitles({}, 'en')).toEqual(['Returns', 'Devoluciones'])
    expect(await readTitles({}, 'es-ES')).toEqual(['Devoluciones', 'Returns'])
    expect(await readTitles({ 'q': 'returns' })).toEqual(['Returns'])
    expect(await readTitles({ 'q': 'margins' })).toEqual([])
    await read(`${HELP_PATH}/${internal.id}`).expect(404)
  })

  it('shows one public article with only what a visitor needs', async () => {
    const article = await addArticle({ title: 'Returns', tags: ['secret-tag'], isPublic: true })
    const response = await read(`${HELP_PATH}/${article.id}`).expect(200)
    expect(response.body).toEqual({ article: { id: article.id, title: 'Returns', body: 'Thirty days.' } })
    await request(app)
      .patch(`/api/knowledge-articles/${article.id}`)
      .set('Cookie', shop.owner.cookieHeader)
      .send({ isPublic: false })
      .expect(200)
    await read(`${HELP_PATH}/${article.id}`).expect(404)
  })

  it('shows nothing while the tab is off', async () => {
    const article = await addArticle({ title: 'Returns', isPublic: true })
    await pool.query('UPDATE widget_settings SET show_help_center = false')
    expect(await readTitles()).toEqual([])
    await read(`${HELP_PATH}/${article.id}`).expect(404)
  })

  it('keeps businesses apart and checks the request', async () => {
    const other = await createShop('help-center-other')
    const article = await addArticle({ title: 'Other shop', isPublic: true }, other.owner)
    expect(await readTitles()).toEqual([])
    await read(`${HELP_PATH}/${article.id}`).expect(404)
    await read(`${HELP_PATH}/not-an-id`).expect(404)
    await request(app).get(HELP_PATH).query({ widgetKey: `wk_${'0'.repeat(32)}` }).expect(401)
    await read(HELP_PATH, { 'q': 'x'.repeat(201) }).expect(400)
    await pool.query("UPDATE businesses SET allowed_widget_origins = '{https://shop.example}' WHERE id = $1", [shop.businessId])
    await read(HELP_PATH, { embedOrigin: 'https://elsewhere.example' }).expect(403)
  })

  it('keeps both new settings when an older page saves without them', async () => {
    const settings = {
      brandColor: null, position: 'right', greeting: null, launcherText: null, replyTimeText: null, requireName: false,
      requireEmail: false, offlineMessage: null, timezone: 'UTC', businessHours: null, showOnlineStatus: true,
    }
    const save = (body) => request(app).put('/api/business/widget-settings').set('Cookie', shop.owner.cookieHeader).send(body)
    expect((await save({ ...settings, emailReplies: true, showHelpCenter: false }).expect(200)).body.settings).toMatchObject({ emailReplies: true, showHelpCenter: false })
    expect((await save(settings).expect(200)).body.settings).toMatchObject({ emailReplies: true, showHelpCenter: false })
    await save({ ...settings, emailReplies: 'yes' }).expect(400)
  })
})
