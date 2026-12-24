import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { createApp } from '../src/app.js'
import { createSocketRealtimePublisher } from '../src/realtime/realtimePublisher.js'
import { buildConversationRoomName } from '../src/realtime/conversationRoomNames.js'
import { createRecordingRealtimePublisher } from './helpers/recordingRealtimePublisher.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'

// #221: internal notes. Staff only: never shown to the customer, never sent to the AI.

const NOTE_TEXT = 'Offer a refund only if they ask twice.'
let realtimePublisher
let app

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  realtimePublisher = createRecordingRealtimePublisher()
  app = createApp({ realtimePublisher })
})
afterAll(closeTestDatabase)

async function startVisitorChat(businessId) {
  const keyResult = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [businessId])
  const response = await request(app).post('/api/widget/sessions').send({ widgetKey: keyResult.rows[0].widget_key })
  expect(response.status).toBe(201)
  return { conversationId: response.body.conversation.id, sessionToken: response.body.sessionToken }
}

function postNote(staff, conversationId, body) {
  return request(app).post(`/api/conversations/${conversationId}/notes`).set('Cookie', staff.cookieHeader).send({ body })
}

function getNotes(staff, conversationId, query = '') {
  return request(app).get(`/api/conversations/${conversationId}/notes${query}`).set('Cookie', staff.cookieHeader)
}

describe('internal notes (#221)', () => {
  it('lets every role add a note and lists them in order with the author', async () => {
    const { businessId, owner, admin, agent } = await createBusinessWithStaff('notes')
    const { conversationId } = await startVisitorChat(businessId)

    for (const [index, staff] of [owner, admin, agent].entries()) {
      const response = await postNote(staff, conversationId, `  Note ${index}  `)
      expect(response.status).toBe(201)
      expect(response.body.note).toMatchObject({ conversationId, authorUserId: staff.userId, body: `Note ${index}` })
    }

    const response = await getNotes(agent, conversationId)
    expect(response.status).toBe(200)
    expect(response.body.nextCursor).toBeNull()
    expect(response.body.notes.map((note) => [note.body, note.authorName])).toEqual([
      ['Note 0', 'Olivia Owner'],
      ['Note 1', 'Test admin'],
      ['Note 2', 'Test agent'],
    ])
  })

  it('pages from the newest notes back', async () => {
    const { businessId, agent } = await createBusinessWithStaff('notes-pages')
    const { conversationId } = await startVisitorChat(businessId)
    for (const body of ['A', 'B', 'C']) await postNote(agent, conversationId, body)

    const firstPage = await getNotes(agent, conversationId, '?limit=2')
    expect(firstPage.body.notes.map((note) => note.body)).toEqual(['B', 'C'])
    const secondPage = await getNotes(agent, conversationId, `?limit=2&cursor=${firstPage.body.nextCursor}`)
    expect(secondPage.body.notes.map((note) => note.body)).toEqual(['A'])
    expect(secondPage.body.nextCursor).toBeNull()
  })

  it('works on a resolved conversation and changes nothing about it', async () => {
    const { businessId, agent } = await createBusinessWithStaff('notes-resolved')
    const { conversationId } = await startVisitorChat(businessId)
    await request(app).patch(`/api/conversations/${conversationId}`).set('Cookie', agent.cookieHeader).send({ status: 'resolved' })
    const readConversation = async () =>
      (await request(app).get(`/api/conversations/${conversationId}`).set('Cookie', agent.cookieHeader)).body.conversation
    const conversationBefore = await readConversation()
    expect(conversationBefore.status).toBe('resolved')

    expect((await postNote(agent, conversationId, NOTE_TEXT)).status).toBe(201)

    expect(await readConversation()).toEqual(conversationBefore)
  })

  it.each([['an empty note', '   '], ['a note over 5000 characters', 'x'.repeat(5001)], ['a body that is not text', 5]])(
    'refuses %s',
    async (_name, body) => {
      const { businessId, agent } = await createBusinessWithStaff('notes-invalid')
      const { conversationId } = await startVisitorChat(businessId)

      expect((await postNote(agent, conversationId, body)).status).toBe(400)
    },
  )

  it('hides conversations of another business and needs a staff session', async () => {
    const { businessId, agent } = await createBusinessWithStaff('notes-a')
    const other = await createBusinessWithStaff('notes-b')
    const { conversationId, sessionToken } = await startVisitorChat(businessId)
    await postNote(agent, conversationId, NOTE_TEXT)

    expect((await postNote(other.owner, conversationId, 'Hi')).status).toBe(404)
    expect((await getNotes(other.owner, conversationId)).status).toBe(404)
    const visitorResponse = await request(app)
      .get(`/api/conversations/${conversationId}/notes`)
      .set('Authorization', `Bearer ${sessionToken}`)
    expect(visitorResponse.status).toBe(401)
  })

  it('never shows a note to the customer', async () => {
    const { businessId, agent } = await createBusinessWithStaff('notes-visitor')
    const { conversationId, sessionToken } = await startVisitorChat(businessId)
    await postNote(agent, conversationId, NOTE_TEXT)

    const visitorResponse = await request(app).get('/api/widget/session').set('Authorization', `Bearer ${sessionToken}`)
    expect(visitorResponse.status).toBe(200)
    expect(JSON.stringify(visitorResponse.body)).not.toContain(NOTE_TEXT)
  })

  it('sends the live event to the staff room only', async () => {
    const { businessId, agent } = await createBusinessWithStaff('notes-live')
    const { conversationId } = await startVisitorChat(businessId)
    realtimePublisher.publishedEvents.length = 0
    const { body } = await postNote(agent, conversationId, NOTE_TEXT)
    expect(realtimePublisher.publishedEvents).toEqual([
      { type: 'note.created', businessId, conversationId, note: { ...body.note, createdAt: expect.any(Date) } },
    ])

    const emitted = []
    const socketServer = { ['to']: (roomName) => ({ emit: (eventName) => emitted.push([roomName, eventName]) }) }
    createSocketRealtimePublisher(socketServer).publish(realtimePublisher.publishedEvents)
    expect(emitted).toEqual([[buildConversationRoomName(conversationId), 'note:created']])
  })

  // The AI prompts are built from the other repositories, so no other file may read the table.
  it('is read only by its own repository and the customer data export', () => {
    const sourceDirectory = join(import.meta.dirname, '..', 'src')
    const listFiles = (directory) =>
      readdirSync(directory).flatMap((entry) => {
        const path = join(directory, entry)
        return statSync(path).isDirectory() ? listFiles(path) : [path]
      })
    const matches = (pattern) =>
      listFiles(sourceDirectory)
        .filter((path) => path.endsWith('.js') && pattern.test(readFileSync(path, 'utf8')))
        .map((path) => relative(join(sourceDirectory), path).split('/').at(-1))
        .sort()

    expect(matches(/internal_notes/)).toEqual(['dataRequestsRepository.js', 'internalNotesRepository.js'])
    expect(matches(/from '.*internalNotesRepository\.js'/)).toEqual(['internalNotesService.js'])
  })
})
