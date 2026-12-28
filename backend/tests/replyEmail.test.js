import { createServer } from 'node:http'
import { io as createSocketClient } from 'socket.io-client'
import request from 'supertest'
import { pool } from '../src/db/databasePool.js'
import { createMemoryEmailTransport, setEmailTransport } from '../src/email/emailTransport.js'
import { renderEmail } from '../src/email/emailTemplates.js'
import { createReplyEmailQueue } from '../src/jobs/replyEmailJob.js'
import { createSocketGateway } from '../src/realtime/socketGateway.js'
import { clearTestDatabase, closeTestDatabase, prepareTestDatabase } from './helpers/databaseTestHelper.js'
import { sendApprovedStaffReply } from './helpers/draftTestHelper.js'
import { createBusinessWithStaff } from './helpers/staffTestHelper.js'
import { app } from './helpers/testApp.js'

// The email with a reply for a visitor who has left (#228).

const EMAIL = 'visitor@example.com'
const SHOP_ORIGIN = 'https://shop.example'
let shop
let widgetKey

beforeAll(prepareTestDatabase)
beforeEach(async () => {
  await clearTestDatabase()
  setEmailTransport(createMemoryEmailTransport())
  shop = await createBusinessWithStaff('reply-email')
  await pool.query('UPDATE users SET email_verified_at = now()')
  await pool.query('INSERT INTO widget_settings (business_id, email_replies) VALUES ($1, true)', [shop.businessId])
  const { rows } = await pool.query('UPDATE businesses SET allowed_widget_origins = $2 WHERE id = $1 RETURNING widget_key', [shop.businessId, [SHOP_ORIGIN]])
  widgetKey = rows[0].widget_key
})
afterEach(() => setEmailTransport(null))
afterAll(closeTestDatabase)

async function startChat({ email = EMAIL, embedOrigin = SHOP_ORIGIN } = {}) {
  const session = await request(app).post('/api/widget/sessions').send({ widgetKey, email, embedOrigin }).expect(201)
  const { sessionToken } = session.body
  const message = await request(app)
    .post('/api/widget/messages')
    .set('Authorization', `Bearer ${sessionToken}`)
    .send({ body: 'Private question' })
    .expect(201)
  return { sessionToken, conversationId: message.body.message.conversationId }
}

async function reply(conversationId, body) {
  const response = await sendApprovedStaffReply(app, { cookieHeader: shop.admin.cookieHeader, conversationId, body })
  expect(response.status).toBeLessThan(300)
}

async function readReplyJobs() {
  const { rows } = await pool.query(
    `SELECT id, business_id AS "businessId", payload, extract(epoch FROM run_at - created_at) AS "delaySeconds"
     FROM jobs WHERE queue_name = 'reply_email' ORDER BY id`,
  )
  return rows
}

// Runs one reply job and returns the emails it queued.
async function run(job) {
  await pool.query("DELETE FROM jobs WHERE queue_name = 'email_delivery'")
  await createReplyEmailQueue().handle(job)
  const { rows } = await pool.query("SELECT payload FROM jobs WHERE queue_name = 'email_delivery'")
  return rows.map((row) => row.payload)
}

const markSeen = (when) => pool.query(`UPDATE widget_sessions SET last_seen_at = ${when}`)

describe('reply emails', () => {
  it('emails every unseen reply once, two minutes later, without what the visitor wrote', async () => {
    const { conversationId } = await startChat()
    await reply(conversationId, 'We have them in blue.')
    await reply(conversationId, 'And in red.')
    const [firstJob, secondJob] = await readReplyJobs()
    expect(Math.round(firstJob.delaySeconds)).toBe(120)

    const [email] = await run(firstJob)
    expect(email).toMatchObject({ template: 'conversationReply', recipient: EMAIL })
    expect(email.data.replies).toEqual(['We have them in blue.', 'And in red.'])
    expect(email.data.chatLink).toBe(SHOP_ORIGIN)
    expect(JSON.stringify(email)).not.toContain('Private question')
    expect(await run(secondJob)).toEqual([])

    await reply(conversationId, 'One more thing.')
    const [laterEmail] = await run((await readReplyJobs()).at(-1))
    expect(laterEmail.data.replies).toEqual(['One more thing.'])
  })

  it('sends nothing when the visitor was connected after the reply', async () => {
    const { conversationId } = await startChat()
    await reply(conversationId, 'Hello')
    await markSeen('now()')
    expect(await run((await readReplyJobs())[0])).toEqual([])
  })

  it('emails only what came after the visitor left', async () => {
    const { conversationId } = await startChat()
    await reply(conversationId, 'Seen')
    await markSeen('now()')
    await reply(conversationId, 'Not seen')
    const [email] = await run((await readReplyJobs()).at(-1))
    expect(email.data.replies).toEqual(['Not seen'])
  })

  it('links only to a website the business listed', async () => {
    await pool.query("UPDATE businesses SET allowed_widget_origins = '{}' WHERE id = $1", [shop.businessId])
    const { conversationId } = await startChat({ embedOrigin: 'https://not-the-shop.example' })
    await reply(conversationId, 'Hello')
    const [email] = await run((await readReplyJobs())[0])
    expect(email.data.chatLink).toBeNull()
    const { text, html } = renderEmail(email.template, email.data)
    expect(text).toContain('Hello')
    expect(html).not.toContain('<a href')
  })

  it('needs the setting, an address and working email', async () => {
    const withoutAddress = await startChat({ email: undefined })
    await pool.query('UPDATE customers SET email = NULL')
    await reply(withoutAddress.conversationId, 'Hello')
    const { conversationId } = await startChat()
    await pool.query('UPDATE widget_settings SET email_replies = false')
    await reply(conversationId, 'Hello')
    await pool.query('UPDATE widget_settings SET email_replies = true')
    setEmailTransport(null)
    await reply(conversationId, 'Hello again')
    expect(await readReplyJobs()).toEqual([])
  })

  it('sends nothing once the customer is blocked or the setting is off', async () => {
    const { conversationId } = await startChat()
    await reply(conversationId, 'Hello')
    const [job] = await readReplyJobs()
    await pool.query('UPDATE widget_settings SET email_replies = false')
    expect(await run(job)).toEqual([])
    await pool.query('UPDATE widget_settings SET email_replies = true')
    await pool.query('UPDATE customers SET blocked_at = now()')
    expect(await run(job)).toEqual([])
    await pool.query('UPDATE customers SET blocked_at = NULL')
    expect(await run(job)).toHaveLength(1)
  })

  it('remembers when the chat was connected', async () => {
    const { sessionToken } = await startChat()
    const httpServer = createServer()
    createSocketGateway(httpServer, { sessionCheckIntervalMilliseconds: 50 })
    await new Promise((resolve) => httpServer.listen(0, resolve))
    const client = createSocketClient(`http://localhost:${httpServer.address().port}`, {
      transports: ['websocket'],
      forceNew: true,
      reconnection: false,
      auth: { widgetSessionToken: sessionToken },
    })
    const readSeen = async () => (await pool.query('SELECT last_seen_at FROM widget_sessions')).rows[0].last_seen_at?.getTime() ?? 0
    const waitForLaterThan = async (moment) => {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const seen = await readSeen()
        if (seen > moment) return seen
        await new Promise((resolve) => setTimeout(resolve, 20))
      }
      throw new Error('The visitor was not marked as seen.')
    }
    try {
      const connectedAt = await waitForLaterThan(0)
      await waitForLaterThan(connectedAt)
    } finally {
      client.close()
      await new Promise((resolve) => setTimeout(resolve, 200))
      await new Promise((resolve) => httpServer.close(resolve))
    }
    const leftAt = await readSeen()
    await new Promise((resolve) => setTimeout(resolve, 150))
    expect(await readSeen()).toBe(leftAt)
  })
})
