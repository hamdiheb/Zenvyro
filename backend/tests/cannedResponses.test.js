import { afterAll, beforeAll, beforeEach, describe, expect, it } from '@jest/globals'
import { randomUUID } from 'node:crypto'
import request from 'supertest'
import { createApp } from '../src/app.js'
import { createRecordingRealtimePublisher } from './helpers/recordingRealtimePublisher.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'

// #222: canned responses. Managers write them, every staff member can read them.

const PATH = '/api/canned-responses'
const REFUND = { shortcutText: 'refund', body: 'You can return it within 30 days.' }
let app

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  app = createApp({ realtimePublisher: createRecordingRealtimePublisher() })
})
afterAll(closeTestDatabase)

const list = (staff) => request(app).get(PATH).set('Cookie', staff.cookieHeader)
const create = (staff, body) => request(app).post(PATH).set('Cookie', staff.cookieHeader).send(body)
const update = (staff, id, body) => request(app).patch(`${PATH}/${id}`).set('Cookie', staff.cookieHeader).send(body)
const remove = (staff, id) => request(app).delete(`${PATH}/${id}`).set('Cookie', staff.cookieHeader)

describe('canned responses (#222)', () => {
  it('lets managers write them and every role read them, sorted by shortcut', async () => {
    const { owner, admin, agent } = await createBusinessWithStaff('canned')
    const created = await create(owner, REFUND)
    expect(created.status).toBe(201)
    expect(created.body.cannedResponse).toMatchObject(REFUND)
    expect((await create(admin, { shortcutText: 'hello', body: 'Hi there!' })).status).toBe(201)

    for (const staff of [owner, admin, agent]) {
      const response = await list(staff)
      expect(response.status).toBe(200)
      expect(response.body.cannedResponses.map((item) => item.shortcutText)).toEqual(['hello', 'refund'])
    }
  })

  it('edits one field at a time and deletes', async () => {
    const { owner, admin } = await createBusinessWithStaff('canned-edit')
    const { id } = (await create(owner, REFUND)).body.cannedResponse

    expect((await update(admin, id, { body: 'New text' })).body.cannedResponse).toMatchObject({ shortcutText: 'refund', body: 'New text' })
    expect((await update(admin, id, { shortcutText: '/Returns' })).body.cannedResponse).toMatchObject({ shortcutText: 'returns', body: 'New text' })
    expect((await update(admin, id, {})).status).toBe(400)

    expect((await remove(admin, id)).status).toBe(204)
    expect((await remove(admin, id)).status).toBe(404)
    expect((await update(admin, id, REFUND)).status).toBe(404)
    expect((await list(owner)).body.cannedResponses).toEqual([])
  })

  it('refuses writes from an agent and any call without a session', async () => {
    const { owner, agent } = await createBusinessWithStaff('canned-roles')
    const { id } = (await create(owner, REFUND)).body.cannedResponse

    expect((await create(agent, { shortcutText: 'x', body: 'x' })).status).toBe(403)
    expect((await update(agent, id, { body: 'x' })).status).toBe(403)
    expect((await remove(agent, id)).status).toBe(403)
    expect((await request(app).get(PATH)).status).toBe(401)
    expect((await list(owner)).body.cannedResponses).toHaveLength(1)
  })

  it('treats /Refund and refund as the same shortcut, per business', async () => {
    const { owner } = await createBusinessWithStaff('canned-same')
    const { owner: otherOwner } = await createBusinessWithStaff('canned-other')
    await create(owner, REFUND)
    const { id } = (await create(owner, { shortcutText: 'hello', body: 'Hi' })).body.cannedResponse

    expect((await create(owner, { ...REFUND, shortcutText: ' /Refund ' })).status).toBe(409)
    expect((await update(owner, id, { shortcutText: 'REFUND' })).status).toBe(409)
    expect((await create(otherOwner, REFUND)).status).toBe(201)
  })

  it('never reaches another business', async () => {
    const { owner } = await createBusinessWithStaff('canned-mine')
    const { owner: otherOwner } = await createBusinessWithStaff('canned-theirs')
    const { id } = (await create(owner, REFUND)).body.cannedResponse

    expect((await list(otherOwner)).body.cannedResponses).toEqual([])
    expect((await update(otherOwner, id, { body: 'x' })).status).toBe(404)
    expect((await remove(otherOwner, id)).status).toBe(404)
    expect((await update(owner, randomUUID(), { body: 'x' })).status).toBe(404)
    expect((await remove(owner, 'not-an-id')).status).toBe(404)
    expect((await list(owner)).body.cannedResponses[0]).toMatchObject(REFUND)
  })

  it.each([
    ['a missing shortcut', { body: 'x' }],
    ['a shortcut with a space', { shortcutText: 'my refund', body: 'x' }],
    ['only a slash', { shortcutText: '/', body: 'x' }],
    ['a shortcut over 40 characters', { shortcutText: 'x'.repeat(41), body: 'x' }],
    ['a missing text', { shortcutText: 'x' }],
    ['an empty text', { shortcutText: 'x', body: '  ' }],
    ['a text longer than a message', { shortcutText: 'x', body: 'x'.repeat(5001) }],
    ['a text that is not a string', { shortcutText: 'x', body: 5 }],
  ])('refuses %s', async (_name, body) => {
    const { owner } = await createBusinessWithStaff('canned-invalid')
    expect((await create(owner, body)).status).toBe(400)
  })

  it('accepts accented shortcuts, however the accent was typed', async () => {
    const { owner } = await createBusinessWithStaff('canned-accents')
    expect((await create(owner, { shortcutText: 'devoluci\u00f3n', body: 'x' })).status).toBe(201)
    expect((await create(owner, { shortcutText: 'devolucio\u0301n', body: 'x' })).status).toBe(409)
  })
})
