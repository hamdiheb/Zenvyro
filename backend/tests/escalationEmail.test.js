import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { createMemoryEmailTransport, setEmailTransport } from '../src/email/emailTransport.js'
import { createEscalationEmailQueue } from '../src/jobs/escalationEmailJob.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { sendApprovedStaffReply } from './helpers/draftTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { app } from './helpers/testApp.js'
import { startVisitorConversation } from './helpers/widgetTestHelper.js'

// The email about a customer who waits for a person (#224).

let shop
let emails

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  setEmailTransport(createMemoryEmailTransport())
  shop = await createBusinessWithStaff('waiting')
  await pool.query('UPDATE users SET email_verified_at = now()')
  const people = await pool.query('SELECT id, email FROM users')
  const emailOf = (person) => people.rows.find((row) => row.id === person.userId).email
  emails = { owner: emailOf(shop.owner), admin: emailOf(shop.admin), agent: emailOf(shop.agent) }
})
afterEach(() => setEmailTransport(null))
afterAll(closeTestDatabase)

const requestAs = (person, method, path) => request(app)[method](path).set('Cookie', person.cookieHeader)
const patch = (person, conversationId, changes) =>
  requestAs(person, 'patch', `/api/conversations/${conversationId}`).send(changes).expect(200)

async function startChat() {
  const { rows } = await pool.query('SELECT widget_key FROM businesses WHERE id = $1', [shop.businessId])
  const { conversation } = await startVisitorConversation(app, { widgetKey: rows[0].widget_key, name: 'Riley Customer' })
  return conversation.id
}

async function sendReply(conversationId) {
  const { cookieHeader } = shop.admin
  const response = await sendApprovedStaffReply(app, { cookieHeader, conversationId, body: 'Hello, I can help.' })
  expect(response.status).toBeLessThan(300)
}

async function readEscalationJobs() {
  const result = await pool.query(
    `SELECT id, business_id AS "businessId", payload, extract(epoch FROM run_at - created_at) AS "delaySeconds"
     FROM jobs WHERE queue_name = 'escalation_email' ORDER BY id`,
  )
  return result.rows
}

// Runs the newest escalation job and returns who was written to since the last call.
async function runLatestJob() {
  await pool.query("DELETE FROM jobs WHERE queue_name = 'email_delivery'")
  await createEscalationEmailQueue().handle((await readEscalationJobs()).at(-1))
  const result = await pool.query("SELECT payload FROM jobs WHERE queue_name = 'email_delivery'")
  return result.rows.map((row) => row.payload)
}
const runAndListRecipients = async () => (await runLatestJob()).map((payload) => payload.recipient).sort()

describe('escalation emails', () => {
  it('writes to owners and admins after 2 minutes, without anything about the customer', async () => {
    const conversationId = await startChat()
    await patch(shop.agent, conversationId, { status: 'escalated' })
    const [job] = await readEscalationJobs()
    expect(Math.round(job.delaySeconds)).toBe(120)

    const payloads = await runLatestJob()
    expect(payloads.map((payload) => payload.recipient).sort()).toEqual([emails.owner, emails.admin].sort())
    expect(payloads[0].template).toBe('escalationAlert')
    expect(payloads[0].data.conversationLink).toMatch(new RegExp(`/agent/conversations/${conversationId}$`))
    expect(JSON.stringify(payloads)).not.toContain('Riley')
  })

  it('writes only to the assignee, once they switched the emails on', async () => {
    const conversationId = await startChat()
    await patch(shop.owner, conversationId, { assignedAgentId: shop.agent.userId })
    await patch(shop.owner, conversationId, { status: 'escalated' })
    expect(await runAndListRecipients()).toEqual([])
    await requestAs(shop.agent, 'patch', '/api/account/notifications').send({ escalationEmails: true }).expect(200)
    expect(await runAndListRecipients()).toEqual([emails.agent])
  })

  it('does not write to the person who escalated, or to someone who cannot get it', async () => {
    const conversationId = await startChat()
    await patch(shop.owner, conversationId, { status: 'escalated' })
    await pool.query('UPDATE users SET email_verified_at = NULL WHERE id = $1', [shop.admin.userId])
    expect(await runAndListRecipients()).toEqual([])
    await pool.query('UPDATE users SET email_verified_at = now(), deactivated_at = now() WHERE id = $1', [shop.admin.userId])
    expect(await runAndListRecipients()).toEqual([])
    await pool.query('UPDATE users SET deactivated_at = NULL WHERE id = $1', [shop.admin.userId])
    expect(await runAndListRecipients()).toEqual([emails.admin])
  })

  it.each([
    ['replied', sendReply],
    ['took it over', (id) => requestAs(shop.admin, 'post', `/api/conversations/${id}/takeover`).expect(200)],
    ['resolved it', (id) => patch(shop.admin, id, { status: 'resolved' })],
  ])('sends nothing when a colleague %s in the meantime', async (_label, act) => {
    const conversationId = await startChat()
    await patch(shop.agent, conversationId, { status: 'escalated' })
    await act(conversationId)
    expect(await runAndListRecipients()).toEqual([])
  })

  it('sends one email per person in 10 minutes', async () => {
    await patch(shop.agent, await startChat(), { status: 'escalated' })
    expect(await runAndListRecipients()).toHaveLength(2)
    await patch(shop.agent, await startChat(), { status: 'escalated' })
    expect(await runAndListRecipients()).toEqual([])
    await pool.query("UPDATE users SET escalation_email_sent_at = now() - interval '11 minutes'")
    expect(await runAndListRecipients()).toHaveLength(2)
  })

  it('still writes about a conversation that was escalated, handled and escalated again', async () => {
    const conversationId = await startChat()
    await patch(shop.agent, conversationId, { status: 'escalated' })
    await patch(shop.agent, conversationId, { status: 'open' })
    await patch(shop.agent, conversationId, { status: 'escalated' })
    expect(await readEscalationJobs()).toHaveLength(2)
    expect(await runAndListRecipients()).toHaveLength(2)
  })

  it('queues nothing while email is off', async () => {
    setEmailTransport(null)
    await patch(shop.agent, await startChat(), { status: 'escalated' })
    expect(await readEscalationJobs()).toEqual([])
  })
})
