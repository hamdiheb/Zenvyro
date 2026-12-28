import request from 'supertest'
import { AiProviderError, AI_ERROR_CODES } from '../src/ai/aiProviderError.js'
import { pool } from '../src/db/databasePool.js'
import { createAutopilotReplyQueue } from '../src/jobs/autopilotReplyJob.js'
import { createHandoffSummaryQueue } from '../src/jobs/handoffSummaryJob.js'
import { HANDOFF_SUMMARY_QUEUE_NAME } from '../src/jobs/queueNames.js'
import { toJob } from '../src/jobs/jobQueue.js'
import { createRecordingRealtimePublisher } from './helpers/recordingRealtimePublisher.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { app } from './helpers/testApp.js'

// The note for the agent who takes over from the AI (#213).

const LONG_QUESTION = `I ordered the blue running shoes on 02/12/2026 and they still have not arrived. ${'I wrote twice already. '.repeat(12)}`
const SUMMARY = 'The customer waits for blue running shoes ordered on 02/12/2026. Nobody has answered yet.'
const SILENT_LOGGER = { log() {}, warn() {}, error() {} }
const realtimePublisher = createRecordingRealtimePublisher()

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  realtimePublisher.publishedEvents.length = 0
})
afterAll(closeTestDatabase)

// An AI-mode conversation whose last message the AI hands over, through the real autopilot queue.
async function handOver({ body = LONG_QUESTION } = {}) {
  const { businessId, agent } = await createBusinessWithStaff('handoff')
  const { conversation } = (await request(app)
    .post('/api/conversations')
    .set('Cookie', agent.cookieHeader)
    .send({ customer: { name: 'Riley Customer' } })).body
  await pool.query(`UPDATE conversations SET mode = 'ai', handoff_summary = 'An older note.' WHERE id = $1`, [conversation.id])
  const messageResult = await pool.query(
    `INSERT INTO messages (business_id, conversation_id, sender_type, body) VALUES ($1, $2, 'customer', $3) RETURNING id`,
    [businessId, conversation.id, body],
  )
  const autopilotQueue = createAutopilotReplyQueue({
    completeJson: async () => { throw new AiProviderError(AI_ERROR_CODES.allModelsFailed, 'down') },
    getActiveConfig: async () => ({ id: null, snapshot: { settings: {}, rules: [] } }),
    retrieveKnowledge: async () => [],
    realtimePublisher,
    logger: SILENT_LOGGER,
  })
  await autopilotQueue.handle({
    businessId,
    payload: { conversationId: conversation.id, customerMessageId: messageResult.rows[0].id },
    attemptCount: 1,
    maximumAttemptCount: 5,
  })
  const jobResult = await pool.query('SELECT * FROM jobs WHERE queue_name = $1', [HANDOFF_SUMMARY_QUEUE_NAME])
  const readConversation = async () =>
    (await request(app).get(`/api/conversations/${conversation.id}`).set('Cookie', agent.cookieHeader)).body.conversation
  return { conversationId: conversation.id, job: toJob(jobResult.rows[0]), readConversation }
}

function buildQueue(answer = async () => ({ parsedOutput: { summary: SUMMARY } })) {
  const calls = []
  const queue = createHandoffSummaryQueue({
    completeJson: async (input) => {
      calls.push(input)
      return answer(input)
    },
    getActiveConfig: async () => ({ id: null, snapshot: { settings: { modelTier: 'economy' } } }),
    realtimePublisher,
  })
  return { queue, calls }
}

it('hands over at once without a note, then adds it and tells the inbox', async () => {
  const { job, readConversation } = await handOver()
  expect(await readConversation()).toMatchObject({ mode: 'human', status: 'escalated', handoffSummary: null, handoffSummaryAt: null })

  realtimePublisher.publishedEvents.length = 0
  const { queue, calls } = buildQueue()
  await queue.handle(job)

  expect(await readConversation()).toMatchObject({ handoffSummary: SUMMARY, handoffSummaryAt: expect.any(String) })
  expect(realtimePublisher.publishedEvents).toEqual([
    expect.objectContaining({ type: 'conversation.updated', conversation: expect.objectContaining({ handoffSummary: SUMMARY }) }),
  ])
  expect(calls[0]).toMatchObject({ purpose: 'handoff_summary', task: 'summary', modelTier: 'economy' })
  expect(calls[0].messages[0].content).not.toContain('running shoes')
  expect(JSON.parse(calls[0].messages[1].content).conversation).toEqual([{ role: 'customer', content: LONG_QUESTION }])
})

it('makes no AI call for a conversation that is quicker to read than its summary', async () => {
  const { job } = await handOver({ body: 'Can I talk to someone?' })
  const { queue, calls } = buildQueue()
  await queue.handle(job)
  expect(calls).toEqual([])
})

it('drops the note when the conversation was resolved while it was being written', async () => {
  const { conversationId, job, readConversation } = await handOver()
  const { queue } = buildQueue(async () => {
    await pool.query(`UPDATE conversations SET status = 'resolved', resolved_at = now() WHERE id = $1`, [conversationId])
    return { parsedOutput: { summary: SUMMARY } }
  })
  await queue.handle(job)
  expect((await readConversation()).handoffSummary).toBeNull()
})

it('tries again when the AI is down, but not when the budget is used up', async () => {
  const { job, readConversation } = await handOver()
  const failWith = (code) => buildQueue(async () => { throw new AiProviderError(code, 'no') }).queue.handle(job)
  await expect(failWith(AI_ERROR_CODES.allModelsFailed)).rejects.toThrow(AiProviderError)
  await expect(failWith(AI_ERROR_CODES.budgetExceeded)).resolves.toBeUndefined()
  expect((await readConversation()).handoffSummary).toBeNull()
})
