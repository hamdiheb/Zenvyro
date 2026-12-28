import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { createSocketRealtimePublisher } from '../src/realtime/realtimePublisher.js'
import { rateWidgetConversation } from '../src/services/conversationRatingService.js'
import { findLiveWidgetSessionForToken } from '../src/services/widgetSessionService.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { postVisitorMessage, startVisitorConversation } from './helpers/widgetTestHelper.js'

// The visitor's rating of a resolved conversation (#216).

beforeAll(prepareTestDatabase)
beforeEach(clearTestDatabase)
afterAll(closeTestDatabase)

async function openConversation(name) {
  const staff = await createBusinessWithStaff(name)
  const widgetKey = (await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [staff.businessId])).rows[0].widget_key
  const { sessionToken, conversation } = await startVisitorConversation(app, { widgetKey })
  return { staff, widgetKey, sessionToken, conversationId: conversation.id }
}

const asOwner = (staff, method, path) => request(app)[method](`/api/conversations${path}`).set('Cookie', staff.owner.cookieHeader)
const setStatus = (chat, status) => asOwner(chat.staff, 'patch', `/${chat.conversationId}`).send({ status })
const rate = (sessionToken, body) => request(app).post('/api/widget/rating').set('Authorization', `Bearer ${sessionToken}`).send(body)
const readVisitorState = async (sessionToken) =>
  (await request(app).get('/api/widget/session').set('Authorization', `Bearer ${sessionToken}`)).body.conversation

describe('POST /api/widget/rating', () => {
  it('saves one rating per resolution, shows it to staff and records an event without the comment', async () => {
    const chat = await openConversation('csat')
    expect(await readVisitorState(chat.sessionToken)).toMatchObject({ status: 'open', isRated: false })
    expect((await rate(chat.sessionToken, { score: 5 })).status).toBe(409)

    expect((await setStatus(chat, 'resolved')).status).toBe(200)
    expect(await readVisitorState(chat.sessionToken)).toMatchObject({ status: 'resolved', isRated: false })
    const { updatedAt } = (await asOwner(chat.staff, 'get', `/${chat.conversationId}`)).body.conversation
    const rated = await rate(chat.sessionToken, { score: 4, comment: '  Quick and friendly  ' })
    expect(rated.status).toBe(200)
    expect(rated.body).toEqual({ conversation: { status: 'resolved', isRated: true } })
    expect((await rate(chat.sessionToken, { score: 1 })).status).toBe(409)

    const { conversation } = (await asOwner(chat.staff, 'get', `/${chat.conversationId}`)).body
    expect(conversation).toMatchObject({ csatScore: 4, csatComment: 'Quick and friendly', csatRatedAt: expect.any(String) })
    // The inbox reloads the activity list when this changes.
    expect(new Date(conversation.updatedAt) > new Date(updatedAt)).toBe(true)
    const { events } = (await asOwner(chat.staff, 'get', `/${chat.conversationId}/events`)).body
    expect(events.at(-1)).toMatchObject({ type: 'csat_rated', actorType: 'customer', details: { score: 4 } })
  })

  it('can be rated again after it is reopened and resolved again, and the new rating counts', async () => {
    const chat = await openConversation('again')
    await setStatus(chat, 'resolved')
    await rate(chat.sessionToken, { score: 2, comment: 'Not solved' })
    await postVisitorMessage(app, { sessionToken: chat.sessionToken, body: 'It still does not work' })
    expect(await readVisitorState(chat.sessionToken)).toMatchObject({ status: 'open', isRated: false })
    await setStatus(chat, 'resolved')
    expect((await rate(chat.sessionToken, { score: 5 })).status).toBe(200)

    const { conversation } = (await asOwner(chat.staff, 'get', `/${chat.conversationId}`)).body
    expect(conversation).toMatchObject({ csatScore: 5, csatComment: null })
  })

  it('saves only one of two ratings sent at the same moment', async () => {
    const chat = await openConversation('twice')
    await setStatus(chat, 'resolved')
    const responses = await Promise.all([rate(chat.sessionToken, { score: 5 }), rate(chat.sessionToken, { score: 1 })])
    expect(responses.map((response) => response.status).sort()).toEqual([200, 409])
  })

  it.each([[{}], [{ score: 0 }], [{ score: 6 }], [{ score: 4.5 }], [{ score: '5' }], [{ score: 5, comment: 'x'.repeat(1001) }]])(
    'refuses %j',
    async (body) => {
      const chat = await openConversation('bad')
      await setStatus(chat, 'resolved')
      expect((await rate(chat.sessionToken, body)).status).toBe(400)
    },
  )

  it('needs a session with a conversation', async () => {
    const { widgetKey } = await openConversation('nothing')
    expect((await rate('unknown', { score: 5 })).status).toBe(401)
    const { sessionToken } = (await request(app).post('/api/widget/sessions').send({ widgetKey })).body
    expect((await rate(sessionToken, { score: 5 })).status).toBe(404)
  })
})

describe('the average on the overview', () => {
  it("covers the last 30 days of this business's ratings only", async () => {
    const chat = await openConversation('average')
    const other = await openConversation('other')
    for (const { sessionToken, score, daysAgo, widgetKey } of [
      { ...chat, score: 5, daysAgo: 0 },
      { ...chat, score: 4, daysAgo: 29, sessionToken: null },
      { ...chat, score: 4, daysAgo: 1, sessionToken: null },
      { ...chat, score: 1, daysAgo: 31, sessionToken: null },
      { ...other, score: 1, daysAgo: 0 },
    ]) {
      const conversationId = sessionToken
        ? (await readVisitorState(sessionToken)).id
        : (await startVisitorConversation(app, { widgetKey })).conversation.id
      await pool.query(`UPDATE conversations SET csat_score = $2, csat_rated_at = now() - make_interval(days => $3) WHERE id = $1`, [
        conversationId, score, daysAgo,
      ])
    }
    const response = await asOwner(chat.staff, 'get', '/counts')
    expect(response.body.rating).toEqual({ averageScore: 4.3, ratingCount: 3, days: 30 })
  })
})

describe('what is sent live', () => {
  it('gives the visitor only the state of the chat, and staff the rating', async () => {
    const chat = await openConversation('live')
    await setStatus(chat, 'resolved')
    const sent = []
    // eslint-disable-next-line id-length -- the name of Socket.IO's method
    const socketServer = { to: (room) => ({ emit: (name, payload) => sent.push({ room, name, payload }) }) }
    await rateWidgetConversation({
      widgetSession: await findLiveWidgetSessionForToken(chat.sessionToken),
      score: 3,
      comment: 'Fine',
      realtimePublisher: createSocketRealtimePublisher(socketServer),
    })
    const { conversationId } = chat
    expect(sent).toEqual([
      expect.objectContaining({ name: 'conversation:updated', payload: { conversation: expect.objectContaining({ csatScore: 3, csatComment: 'Fine' }) } }),
      { room: `conversation:${conversationId}:visitor`, name: 'conversation:state', payload: { conversationId, status: 'resolved', isRated: true } },
    ])
  })
})
