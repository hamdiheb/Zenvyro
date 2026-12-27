import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { findArticlesForRetrieval } from '../src/repositories/knowledgeArticlesRepository.js'
import { buildKnowledgeSearchQuery } from '../src/autopilot/knowledgeRetrieval.js'
import { SEARCH_CONFIG_BY_LANGUAGE, searchConfigForLanguage } from '../src/utils/textSearchConfig.js'

// Knowledge search in the language of each article, and the language of the chat (#219).

let shop

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  shop = await createBusinessWithStaff('lang')
})
afterAll(closeTestDatabase)

const addArticle = async (title, body, language) =>
  (await pool.query('INSERT INTO knowledge_articles (business_id, title, body, language) VALUES ($1, $2, $3, $4) RETURNING id', [shop.businessId, title, body, language])).rows[0].id
const retrieve = async (customerText, language = null) =>
  (await findArticlesForRetrieval(pool, { businessId: shop.businessId, searchQuery: buildKnowledgeSearchQuery(customerText), limit: 4, language })).map((row) => row.title)
const searchAsStaff = async (text) =>
  (await request(app).get(`/api/knowledge-articles?q=${encodeURIComponent(text)}`).set('Cookie', shop.owner.cookieHeader)).body.articles.map((article) => article.title)

describe('the text search configuration of an article', () => {
  it('is the same in the database as in the code, and simple for any other language', async () => {
    for (const [language, config] of Object.entries(SEARCH_CONFIG_BY_LANGUAGE)) {
      const row = (await pool.query('SELECT knowledge_search_config($1)::text AS config', [language])).rows[0]
      expect(row.config).toBe(config)
    }
    expect((await pool.query("SELECT knowledge_search_config('ja')::text AS config")).rows[0].config).toBe('simple')
    expect(searchConfigForLanguage('ja')).toBe('simple')
  })

  it('is stored per article: the vector of a Spanish article has Spanish stems', async () => {
    await addArticle('Envíos', 'Hacemos envíos a toda España', 'es')
    await addArticle('Shipping', 'We ship to all of Spain', 'en')
    const rows = (await pool.query('SELECT language, search_vector::text AS vector FROM knowledge_articles ORDER BY language')).rows
    expect(rows[0].vector).toContain("'ship'")
    expect(rows[1].vector).toContain("'envi'")
  })
})

describe('finding articles', () => {
  it('finds an article by another form of the word, in its own language', async () => {
    await addArticle('Envíos', 'Hacemos envíos a toda España en tres días', 'es')
    await addArticle('Shipping', 'We ship to all of Spain in three days', 'en')
    await addArticle('Devoluciones', 'Puedes devolver tu pedido en treinta días', 'es')
    expect(await retrieve('envío a España')).toEqual(['Envíos'])
    expect(await retrieve('shipped to Spain')).toEqual(['Shipping'])
    expect(await retrieve('devolviendo un pedido')).toEqual(['Devoluciones'])
  })

  it('finds an article in a language without a stemmer by its exact words, and does not mix up businesses', async () => {
    await addArticle('配送', '日本への配送 delivery-japan', 'ja')
    const other = await createBusinessWithStaff('otherlang')
    await pool.query("INSERT INTO knowledge_articles (business_id, title, body, language) VALUES ($1, 'Other', 'delivery-japan', 'ja')", [other.businessId])
    expect(await retrieve('delivery-japan')).toEqual(['配送'])
  })

  it('ranks an article in the customer\'s language higher, and still finds the others', async () => {
    await addArticle('Policy', 'You can return the order', 'en')
    await addArticle('Política', 'You can return the order', 'es')
    const english = await retrieve('return', 'en')
    const spanish = await retrieve('return', 'es')
    expect(english).toHaveLength(2)
    expect(spanish).toHaveLength(2)
    expect(english[0]).toBe('Policy')
    expect(spanish[0]).toBe('Política')
  })

  it('searches the knowledge base of staff with each article\'s language too', async () => {
    await addArticle('Envíos', 'Hacemos envíos a toda España', 'es')
    await addArticle('Shipping', 'We ship to all of Spain', 'en')
    expect(await searchAsStaff('envio')).toEqual(['Envíos'])
    expect(await searchAsStaff('shipping')).toEqual(['Shipping'])
  })

  it('changes the stored vector when the language of an article is edited', async () => {
    const id = await addArticle('Reembolsos', 'Estamos devolviendo tu dinero', 'en')
    expect(await retrieve('devolver')).toEqual([])
    const response = await request(app).patch(`/api/knowledge-articles/${id}`).set('Cookie', shop.owner.cookieHeader).send({ language: 'es' })
    expect(response.status).toBe(200)
    expect(await retrieve('devolver')).toEqual(['Reembolsos'])
  })
})

describe('the language of the chat', () => {
  const startAndWrite = async (acceptLanguage) => {
    const widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])).rows[0].widget_key
    const call = request(app).post('/api/widget/sessions')
    if (acceptLanguage) call.set('Accept-Language', acceptLanguage)
    const { sessionToken } = (await call.send({ widgetKey })).body
    await request(app).post('/api/widget/messages').set('Authorization', `Bearer ${sessionToken}`).send({ body: 'Hola' })
    return (await pool.query('SELECT language FROM conversations ORDER BY created_at DESC LIMIT 1')).rows[0].language
  }

  it.each([
    ['es-ES,es;q=0.9,en;q=0.8', 'es'],
    ['CA', 'ca'],
    ['en-GB', 'en'],
    ['*', null],
    ['x-klingon', null],
    [undefined, null],
  ])('takes the language of the browser from %s', async (header, expected) => {
    expect(await startAndWrite(header)).toBe(expected)
  })
})
