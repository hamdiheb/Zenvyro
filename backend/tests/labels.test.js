import request from 'supertest'
import { app } from './helpers/testApp.js'
import { pool } from '../src/db/databasePool.js'
import { environmentConfig } from '../src/config/environmentConfig.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'

const LABELS_PATH = '/api/labels'
const SESSION_COOKIE_NAME = environmentConfig.sessionCookieName

async function signUpOwner({ businessName, email }) {
  const response = await request(app)
    .post('/api/authentication/sign-up')
    .send({ businessName, name: 'Owner', email, password: 'correct-horse-battery' })
  const setCookies = response.headers['set-cookie'] ?? []
  const cookieHeader = setCookies.find((header) => header.startsWith(`${SESSION_COOKIE_NAME}=`)).split(';')[0]
  return { cookieHeader, businessId: response.body.business.id }
}

async function createLabelThroughApi(cookieHeader, name, colorHex) {
  const body = colorHex ? { name, colorHex } : { name }
  const response = await request(app).post(LABELS_PATH).set('Cookie', cookieHeader).send(body)
  return response.body.label
}

async function createConversationThroughApi(cookieHeader, businessId) {
  const customerResult = await pool.query(`INSERT INTO customers (business_id, name) VALUES ($1, 'Label Customer') RETURNING id`, [
    businessId,
  ])
  const response = await request(app)
    .post('/api/conversations')
    .set('Cookie', cookieHeader)
    .send({ customerId: customerResult.rows[0].id })
  return response.body.conversation
}

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

describe('labels', () => {
  it('creates a label with the default colour and lists it by name', async () => {
    const owner = await signUpOwner({ businessName: 'Label List Shop', email: 'owner@label-list.test' })
    const createResponse = await request(app)
      .post(LABELS_PATH)
      .set('Cookie', owner.cookieHeader)
      .send({ name: 'Refund' })
    expect(createResponse.status).toBe(201)
    expect(createResponse.body.label).toEqual({ id: expect.any(String), name: 'Refund', colorHex: '#4a6cf7' })

    await createLabelThroughApi(owner.cookieHeader, 'Billing', '#00aa55')
    const listResponse = await request(app).get(LABELS_PATH).set('Cookie', owner.cookieHeader)
    expect(listResponse.body.labels.map((label) => label.name)).toEqual(['Billing', 'Refund'])
  })

  it('rejects a duplicate label name inside one business with 409', async () => {
    const owner = await signUpOwner({ businessName: 'Dupe Label Shop', email: 'owner@dupe-label.test' })
    await createLabelThroughApi(owner.cookieHeader, 'Urgent')
    const response = await request(app).post(LABELS_PATH).set('Cookie', owner.cookieHeader).send({ name: 'Urgent' })
    expect(response.status).toBe(409)
    expect(response.body.error).toBe('A label with this name already exists.')
  })

  it('rejects an invalid colour or an empty name with 400', async () => {
    const owner = await signUpOwner({ businessName: 'Bad Label Shop', email: 'owner@bad-label.test' })
    const badColour = await request(app)
      .post(LABELS_PATH)
      .set('Cookie', owner.cookieHeader)
      .send({ name: 'Colour', colorHex: 'blue' })
    expect(badColour.status).toBe(400)
    const emptyName = await request(app).post(LABELS_PATH).set('Cookie', owner.cookieHeader).send({ name: '   ' })
    expect(emptyName.status).toBe(400)
  })

  it('sets a conversation label set and returns it on the conversation', async () => {
    const owner = await signUpOwner({ businessName: 'Set Labels Shop', email: 'owner@set-labels.test' })
    const refundLabel = await createLabelThroughApi(owner.cookieHeader, 'Refund')
    const deliveryLabel = await createLabelThroughApi(owner.cookieHeader, 'Delivery')
    const conversation = await createConversationThroughApi(owner.cookieHeader, owner.businessId)

    const setResponse = await request(app)
      .put(`/api/conversations/${conversation.id}/labels`)
      .set('Cookie', owner.cookieHeader)
      .send({ labelIds: [refundLabel.id, deliveryLabel.id] })
    expect(setResponse.status).toBe(200)
    expect(setResponse.body.conversation.labels.map((label) => label.name)).toEqual(['Delivery', 'Refund'])

    const replaceResponse = await request(app)
      .put(`/api/conversations/${conversation.id}/labels`)
      .set('Cookie', owner.cookieHeader)
      .send({ labelIds: [refundLabel.id] })
    expect(replaceResponse.body.conversation.labels.map((label) => label.name)).toEqual(['Refund'])

    const emptyResponse = await request(app)
      .put(`/api/conversations/${conversation.id}/labels`)
      .set('Cookie', owner.cookieHeader)
      .send({ labelIds: [] })
    expect(emptyResponse.body.conversation.labels).toEqual([])
  })

  it('shows labels on the conversation list', async () => {
    const owner = await signUpOwner({ businessName: 'List Labels Shop', email: 'owner@list-labels.test' })
    const label = await createLabelThroughApi(owner.cookieHeader, 'VIP')
    const conversation = await createConversationThroughApi(owner.cookieHeader, owner.businessId)
    await request(app)
      .put(`/api/conversations/${conversation.id}/labels`)
      .set('Cookie', owner.cookieHeader)
      .send({ labelIds: [label.id] })

    const listResponse = await request(app).get('/api/conversations').set('Cookie', owner.cookieHeader)
    expect(listResponse.body.conversations[0].labels).toEqual([label])
  })

  it('refuses a label that belongs to another business', async () => {
    const owner = await signUpOwner({ businessName: 'Mine Labels Shop', email: 'owner@mine-labels.test' })
    const otherOwner = await signUpOwner({ businessName: 'Theirs Labels Shop', email: 'owner@theirs-labels.test' })
    const foreignLabel = await createLabelThroughApi(otherOwner.cookieHeader, 'Foreign')
    const conversation = await createConversationThroughApi(owner.cookieHeader, owner.businessId)

    const response = await request(app)
      .put(`/api/conversations/${conversation.id}/labels`)
      .set('Cookie', owner.cookieHeader)
      .send({ labelIds: [foreignLabel.id] })
    expect(response.status).toBe(400)
    expect(response.body.error).toBe('Every label must belong to this business.')
  })

  it('returns 401 for the labels list without a session', async () => {
    const response = await request(app).get(LABELS_PATH)
    expect(response.status).toBe(401)
  })
})

describe('managing labels (#229)', () => {
  const update = (staff, labelId, body) => request(app).patch(`${LABELS_PATH}/${labelId}`).set('Cookie', staff.cookieHeader).send(body)
  const remove = (staff, labelId) => request(app).delete(`${LABELS_PATH}/${labelId}`).set('Cookie', staff.cookieHeader)

  it('renames and recolours one field at a time, also on the conversations that have the label', async () => {
    const { owner, admin, businessId } = await createBusinessWithStaff('label-edit')
    const label = await createLabelThroughApi(owner.cookieHeader, 'Refnd', '#00aa55')
    const conversation = await createConversationThroughApi(owner.cookieHeader, businessId)
    await request(app).put(`/api/conversations/${conversation.id}/labels`).set('Cookie', owner.cookieHeader).send({ labelIds: [label.id] })

    expect((await update(owner, label.id, { name: '  Refund ' })).body.label).toEqual({ id: label.id, name: 'Refund', colorHex: '#00aa55' })
    const recoloured = await update(admin, label.id, { colorHex: '#112233' })
    expect(recoloured.status).toBe(200)
    expect(recoloured.body.label).toEqual({ id: label.id, name: 'Refund', colorHex: '#112233' })

    const shown = await request(app).get(`/api/conversations/${conversation.id}`).set('Cookie', owner.cookieHeader)
    expect(shown.body.conversation.labels).toEqual([recoloured.body.label])
  })

  it('refuses a taken name, an empty change and bad values', async () => {
    const { owner } = await createBusinessWithStaff('label-bad')
    await createLabelThroughApi(owner.cookieHeader, 'Refund')
    const label = await createLabelThroughApi(owner.cookieHeader, 'Billing')
    expect((await update(owner, label.id, { name: 'Refund' })).status).toBe(409)
    for (const body of [{}, { name: ' ' }, { name: 'x'.repeat(41) }, { colorHex: 'red' }, { name: 'Fine', colorHex: null }]) {
      expect((await update(owner, label.id, body)).status).toBe(400)
    }
  })

  it('deletes a label and takes it off its conversations', async () => {
    const { owner, businessId } = await createBusinessWithStaff('label-delete')
    const label = await createLabelThroughApi(owner.cookieHeader, 'Old')
    const conversation = await createConversationThroughApi(owner.cookieHeader, businessId)
    await request(app).put(`/api/conversations/${conversation.id}/labels`).set('Cookie', owner.cookieHeader).send({ labelIds: [label.id] })

    expect((await remove(owner, label.id)).status).toBe(204)
    const shown = await request(app).get(`/api/conversations/${conversation.id}`).set('Cookie', owner.cookieHeader)
    expect(shown.status).toBe(200)
    expect(shown.body.conversation.labels).toEqual([])
    expect((await remove(owner, label.id)).status).toBe(404)
    expect((await update(owner, label.id, { name: 'Again' })).status).toBe(404)
    expect((await remove(owner, 'not-an-id')).status).toBe(404)
  })

  it('refuses agents, and managers of another business', async () => {
    const { owner, agent } = await createBusinessWithStaff('label-roles')
    const other = await createBusinessWithStaff('label-other')
    const label = await createLabelThroughApi(owner.cookieHeader, 'Keep')
    expect((await update(agent, label.id, { name: 'Mine' })).status).toBe(403)
    expect((await remove(agent, label.id)).status).toBe(403)
    expect((await update(other.owner, label.id, { name: 'Mine' })).status).toBe(404)
    expect((await remove(other.owner, label.id)).status).toBe(404)
    const list = await request(app).get(LABELS_PATH).set('Cookie', owner.cookieHeader)
    expect(list.body.labels).toEqual([label])
  })
})
