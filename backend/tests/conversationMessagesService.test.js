import { randomUUID } from 'node:crypto'
import { pool } from '../src/db/databasePool.js'
import { ApplicationError } from '../src/utils/applicationError.js'
import {
  appendMessageInTransaction,
  runConversationCommand,
} from '../src/services/conversationMessagesService.js'
import { createRecordingRealtimePublisher } from './helpers/recordingRealtimePublisher.js'
import {
  prepareTestDatabase,
  clearTestDatabase,
  closeTestDatabase,
} from './helpers/databaseTestHelper.js'

const FAILURE_MESSAGE = 'Your message could not be sent. Please try again.'

beforeAll(async () => {
  await prepareTestDatabase()
})

beforeEach(async () => {
  await clearTestDatabase()
})

afterAll(async () => {
  await closeTestDatabase()
})

// One business, a staff agent and a customer with a conversation in the given status.
async function setUpConversation({ status = 'open' } = {}) {
  const businessResult = await pool.query(
    `INSERT INTO businesses (name, slug, widget_key) VALUES ('Append Shop', 'append-shop', 'wk_append_shop') RETURNING id`,
  )
  const businessId = businessResult.rows[0].id

  const agentResult = await pool.query(
    `INSERT INTO users (business_id, name, email, password_hash, role)
     VALUES ($1, 'Append Agent', 'agent@append-shop.test', 'placeholder-hash-not-for-login', 'agent')
     RETURNING id`,
    [businessId],
  )
  const customerResult = await pool.query(
    `INSERT INTO customers (business_id, name) VALUES ($1, 'Append Customer') RETURNING id`,
    [businessId],
  )
  const conversationResult = await pool.query(
    `INSERT INTO conversations (business_id, customer_id, status, resolved_at)
     VALUES ($1, $2, $3, CASE WHEN $3::text = 'resolved' THEN now() ELSE NULL END)
     RETURNING id`,
    [businessId, customerResult.rows[0].id, status],
  )

  return {
    businessId,
    agentId: agentResult.rows[0].id,
    customerId: customerResult.rows[0].id,
    conversationId: conversationResult.rows[0].id,
  }
}

async function readConversationRow(conversationId) {
  const result = await pool.query(`SELECT status, resolved_at FROM conversations WHERE id = $1`, [conversationId])
  return result.rows[0]
}

async function countMessages(conversationId) {
  const result = await pool.query(`SELECT count(*)::int AS message_count FROM messages WHERE conversation_id = $1`, [
    conversationId,
  ])
  return result.rows[0].message_count
}

describe('appendMessageInTransaction', () => {
  it('reopens a resolved conversation when the customer writes, and publishes the new message and state', async () => {
    const { businessId, customerId, conversationId } = await setUpConversation({ status: 'resolved' })
    const realtimePublisher = createRecordingRealtimePublisher()

    const result = await runConversationCommand({ realtimePublisher, failureMessage: FAILURE_MESSAGE }, (client) =>
      appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: 'customer',
        senderId: customerId,
        body: 'I still need help',
      }),
    )

    expect(result.message.body).toBe('I still need help')
    expect(result.conversation.status).toBe('open')
    expect(await readConversationRow(conversationId)).toEqual({ status: 'open', resolved_at: null })
    expect(realtimePublisher.publishedEvents.map((event) => event.type)).toEqual([
      'message.created',
      'conversation.updated',
    ])
    expect(realtimePublisher.publishedEvents[1].conversation.status).toBe('open')
  })

  it('refuses an agent message to a resolved conversation with 409 and saves nothing', async () => {
    const { businessId, agentId, conversationId } = await setUpConversation({ status: 'resolved' })
    const realtimePublisher = createRecordingRealtimePublisher()

    const attempt = runConversationCommand({ realtimePublisher, failureMessage: FAILURE_MESSAGE }, (client) =>
      appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: 'agent',
        senderId: agentId,
        body: 'Replying to a closed chat',
      }),
    )

    await expect(attempt).rejects.toMatchObject({ statusCode: 409 })
    expect(await countMessages(conversationId)).toBe(0)
    expect(await readConversationRow(conversationId)).toEqual(expect.objectContaining({ status: 'resolved' }))
    expect(realtimePublisher.publishedEvents).toEqual([])
  })

  it('answers 404 for a conversation that does not exist, instead of a 500', async () => {
    const { businessId, customerId } = await setUpConversation()
    const realtimePublisher = createRecordingRealtimePublisher()

    const attempt = runConversationCommand({ realtimePublisher, failureMessage: FAILURE_MESSAGE }, (client) =>
      appendMessageInTransaction(client, {
        businessId,
        conversationId: randomUUID(),
        senderType: 'customer',
        senderId: customerId,
        body: 'Is anyone there?',
      }),
    )

    const failure = await attempt.catch((error) => error)
    expect(failure).toBeInstanceOf(ApplicationError)
    expect(failure.statusCode).toBe(404)
    expect(realtimePublisher.publishedEvents).toEqual([])
  })

  it('publishes nothing when the transaction rolls back, and turns the failure into a 500 with the failure message', async () => {
    const { businessId, customerId, conversationId } = await setUpConversation()
    const realtimePublisher = createRecordingRealtimePublisher()

    const attempt = runConversationCommand({ realtimePublisher, failureMessage: FAILURE_MESSAGE }, async (client) => {
      await appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: 'customer',
        senderId: customerId,
        body: 'This write must be rolled back',
      })
      // A later step in the same transaction fails after the message was inserted.
      throw new Error('simulated failure after the insert')
    })

    const failure = await attempt.catch((error) => error)
    expect(failure).toBeInstanceOf(ApplicationError)
    expect(failure.statusCode).toBe(500)
    expect(failure.message).toBe(FAILURE_MESSAGE)
    expect(await countMessages(conversationId)).toBe(0)
    expect(realtimePublisher.publishedEvents).toEqual([])
  })
})
