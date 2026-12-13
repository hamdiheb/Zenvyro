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

// One business, a staff agent and a customer with a conversation in the given status and mode.
// A staff message always needs a draft revision (#42, #149): staff tests pass one from insertDraftRevision.
async function setUpConversation({ status = 'open', mode = 'ai' } = {}) {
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
    `INSERT INTO conversations (business_id, customer_id, status, mode, resolved_at)
     VALUES ($1, $2, $3, $4, CASE WHEN $3::text = 'resolved' THEN now() ELSE NULL END)
     RETURNING id`,
    [businessId, customerResult.rows[0].id, status, mode],
  )

  return {
    businessId,
    agentId: agentResult.rows[0].id,
    customerId: customerResult.rows[0].id,
    conversationId: conversationResult.rows[0].id,
  }
}

// A draft revision row for a staff message, standing in for an approved draft (the draft flow itself is tested in
// messageDrafts.test.js). Each message needs its own revision: one revision sends one message.
async function insertDraftRevision({ businessId, conversationId, agentId }) {
  const draftResult = await pool.query(
    `INSERT INTO message_drafts (business_id, conversation_id, author_user_id) VALUES ($1, $2, $3) RETURNING id`,
    [businessId, conversationId, agentId],
  )
  const revisionResult = await pool.query(
    `INSERT INTO message_draft_revisions (business_id, draft_id, revision_number, input_body)
     VALUES ($1, $2, 1, 'Draft text') RETURNING id`,
    [businessId, draftResult.rows[0].id],
  )
  return revisionResult.rows[0].id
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
    const sourceDraftRevisionId = await insertDraftRevision({ businessId, conversationId, agentId })

    const attempt = runConversationCommand({ realtimePublisher, failureMessage: FAILURE_MESSAGE }, (client) =>
      appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: 'agent',
        senderId: agentId,
        body: 'Replying to a closed chat',
        sourceDraftRevisionId,
      }),
    )

    await expect(attempt).rejects.toMatchObject({ statusCode: 409, message: expect.stringMatching(/resolved/) })
    expect(await countMessages(conversationId)).toBe(0)
    expect(await readConversationRow(conversationId)).toEqual(expect.objectContaining({ status: 'resolved' }))
    expect(realtimePublisher.publishedEvents).toEqual([])
  })

  it.each(['human', 'ai'])('refuses a staff message without a draft revision in %s mode (#42, #149), and saves nothing', async (mode) => {
    const { businessId, agentId, conversationId } = await setUpConversation({ mode })
    const realtimePublisher = createRecordingRealtimePublisher()

    const attempt = runConversationCommand({ realtimePublisher, failureMessage: FAILURE_MESSAGE }, (client) =>
      appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: 'agent',
        senderId: agentId,
        body: 'Unreviewed reply',
      }),
    )

    await expect(attempt).rejects.toMatchObject({ statusCode: 409, message: 'Replies must be approved through drafts.' })
    expect(await countMessages(conversationId)).toBe(0)
    expect(realtimePublisher.publishedEvents).toEqual([])
  })

  it('still accepts a customer message in Human Mode', async () => {
    const { businessId, customerId, conversationId } = await setUpConversation({ mode: 'human' })
    await runConversationCommand({ realtimePublisher: createRecordingRealtimePublisher(), failureMessage: FAILURE_MESSAGE }, (client) =>
      appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: 'customer',
        senderId: customerId,
        body: 'Hello?',
      }),
    )
    expect(await countMessages(conversationId)).toBe(1)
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

describe('appendMessageInTransaction with a clientMessageId (#34)', () => {
  // Timing races can pass by luck once, so the concurrent test repeats a burst several times.
  const DOUBLE_SUBMIT_BURST_COUNT = 5
  const REQUESTS_PER_BURST = 4

  function appendWithClientMessageId(realtimePublisher, input) {
    return runConversationCommand({ realtimePublisher, failureMessage: FAILURE_MESSAGE }, (client) =>
      appendMessageInTransaction(client, input),
    )
  }

  function countPublished(realtimePublisher, eventType) {
    return realtimePublisher.publishedEvents.filter((event) => event.type === eventType).length
  }

  it('saves one row and publishes one message.created when the same clientMessageId is sent concurrently', async () => {
    const { businessId, customerId, conversationId } = await setUpConversation()

    for (let burstIndex = 0; burstIndex < DOUBLE_SUBMIT_BURST_COUNT; burstIndex += 1) {
      const realtimePublisher = createRecordingRealtimePublisher()
      const input = {
        businessId,
        conversationId,
        senderType: 'customer',
        senderId: customerId,
        body: `Double submit ${burstIndex}`,
        clientMessageId: randomUUID(),
      }

      const results = await Promise.all(
        Array.from({ length: REQUESTS_PER_BURST }, () => appendWithClientMessageId(realtimePublisher, input)),
      )

      expect(new Set(results.map((result) => result.message.id)).size).toBe(1)
      expect(results.filter((result) => !result.replayed)).toHaveLength(1)
      expect(countPublished(realtimePublisher, 'message.created')).toBe(1)
    }

    expect(await countMessages(conversationId)).toBe(DOUBLE_SUBMIT_BURST_COUNT)
  })

  it('returns the original message on a retry, without writing or publishing anything', async () => {
    const { businessId, agentId, conversationId } = await setUpConversation()
    const input = {
      businessId,
      conversationId,
      senderType: 'agent',
      senderId: agentId,
      body: 'Your order has shipped',
      clientMessageId: randomUUID(),
      sourceDraftRevisionId: await insertDraftRevision({ businessId, conversationId, agentId }),
    }

    const firstResult = await appendWithClientMessageId(createRecordingRealtimePublisher(), input)
    const retryPublisher = createRecordingRealtimePublisher()
    const retryResult = await appendWithClientMessageId(retryPublisher, input)

    expect(firstResult.replayed).toBe(false)
    expect(retryResult.replayed).toBe(true)
    expect(retryResult.message).toEqual(firstResult.message)
    expect(retryPublisher.publishedEvents).toEqual([])
    expect(await countMessages(conversationId)).toBe(1)
  })

  it('answers a staff retry with the saved message after the conversation was resolved, instead of 409', async () => {
    const { businessId, agentId, conversationId } = await setUpConversation()
    const input = {
      businessId,
      conversationId,
      senderType: 'agent',
      senderId: agentId,
      body: 'Closing this now',
      clientMessageId: randomUUID(),
      sourceDraftRevisionId: await insertDraftRevision({ businessId, conversationId, agentId }),
    }
    const firstResult = await appendWithClientMessageId(createRecordingRealtimePublisher(), input)
    await pool.query(`UPDATE conversations SET status = 'resolved', resolved_at = now() WHERE id = $1`, [conversationId])

    const retryResult = await appendWithClientMessageId(createRecordingRealtimePublisher(), input)

    expect(retryResult.replayed).toBe(true)
    expect(retryResult.message.id).toBe(firstResult.message.id)
  })

  it('does not reopen a resolved conversation on a visitor retry', async () => {
    const { businessId, customerId, conversationId } = await setUpConversation()
    const input = {
      businessId,
      conversationId,
      senderType: 'customer',
      senderId: customerId,
      body: 'Thanks!',
      clientMessageId: randomUUID(),
    }
    await appendWithClientMessageId(createRecordingRealtimePublisher(), input)
    await pool.query(`UPDATE conversations SET status = 'resolved', resolved_at = now() WHERE id = $1`, [conversationId])

    const retryPublisher = createRecordingRealtimePublisher()
    await appendWithClientMessageId(retryPublisher, input)

    expect(await readConversationRow(conversationId)).toEqual(expect.objectContaining({ status: 'resolved' }))
    expect(retryPublisher.publishedEvents).toEqual([])
  })

  it('refuses the same clientMessageId with a different body with 409, without revealing the stored message', async () => {
    const { businessId, customerId, conversationId } = await setUpConversation()
    const clientMessageId = randomUUID()
    const baseInput = { businessId, conversationId, senderType: 'customer', senderId: customerId, clientMessageId }
    await appendWithClientMessageId(createRecordingRealtimePublisher(), { ...baseInput, body: 'Original text' })

    const failure = await appendWithClientMessageId(createRecordingRealtimePublisher(), {
      ...baseInput,
      body: 'Different text',
    }).catch((error) => error)

    expect(failure).toBeInstanceOf(ApplicationError)
    expect(failure.statusCode).toBe(409)
    expect(failure.message).not.toContain('Original text')
    expect(await countMessages(conversationId)).toBe(1)
  })

  it('refuses a clientMessageId already used by another sender with 409', async () => {
    const { businessId, customerId, agentId, conversationId } = await setUpConversation()
    const clientMessageId = randomUUID()
    const body = 'Same words'
    await appendWithClientMessageId(createRecordingRealtimePublisher(), {
      businessId,
      conversationId,
      senderType: 'customer',
      senderId: customerId,
      body,
      clientMessageId,
    })

    const attempt = appendWithClientMessageId(createRecordingRealtimePublisher(), {
      businessId,
      conversationId,
      senderType: 'agent',
      senderId: agentId,
      body,
      clientMessageId,
    })

    await expect(attempt).rejects.toMatchObject({ statusCode: 409 })
    expect(await countMessages(conversationId)).toBe(1)
  })

  it('saves two messages when the same clientMessageId is used in two conversations', async () => {
    const { businessId, customerId, conversationId } = await setUpConversation()
    const otherConversationResult = await pool.query(
      `INSERT INTO conversations (business_id, customer_id, status) VALUES ($1, $2, 'open') RETURNING id`,
      [businessId, customerId],
    )
    const otherConversationId = otherConversationResult.rows[0].id
    const clientMessageId = randomUUID()
    const baseInput = { businessId, senderType: 'customer', senderId: customerId, body: 'Hello', clientMessageId }

    const firstResult = await appendWithClientMessageId(createRecordingRealtimePublisher(), {
      ...baseInput,
      conversationId,
    })
    const secondResult = await appendWithClientMessageId(createRecordingRealtimePublisher(), {
      ...baseInput,
      conversationId: otherConversationId,
    })

    expect(secondResult.replayed).toBe(false)
    expect(secondResult.message.id).not.toBe(firstResult.message.id)
  })

  it('saves every message when no clientMessageId is sent, as before', async () => {
    const { businessId, customerId, conversationId } = await setUpConversation()
    const input = { businessId, conversationId, senderType: 'customer', senderId: customerId, body: 'Hi again' }

    await appendWithClientMessageId(createRecordingRealtimePublisher(), input)
    await appendWithClientMessageId(createRecordingRealtimePublisher(), input)

    expect(await countMessages(conversationId)).toBe(2)
  })
})
