import { pool } from '../src/db/databasePool.js'
import { runInTransaction } from '../src/db/runInTransaction.js'
import { toJob } from '../src/jobs/jobQueue.js'
import { PermanentJobError } from '../src/shared/errors.js'
import { renderEmail, EMAIL_TEMPLATE_NAMES } from '../src/email/emailTemplates.js'
import {
  createResendEmailTransport,
  createMemoryEmailTransport,
  EmailTransportError,
} from '../src/email/emailTransport.js'
import { createEmailDeliveryQueue, enqueueEmail } from '../src/email/emailDeliveryJob.js'
import { prepareTestDatabase, clearTestDatabase, closeTestDatabase } from './helpers/databaseTestHelper.js'

const SILENT_LOGGER = { info() {}, warn() {}, error() {} }
const RESET_LINK = 'https://app.test/reset-password#token=abc'

function createFakeFetch(responses) {
  const calls = []
  const fakeFetch = async (url, options) => {
    calls.push({ url, options, body: JSON.parse(options.body) })
    const next = responses.shift()
    if (next instanceof Error) {
      throw next
    }
    return new Response(JSON.stringify(next.body ?? {}), { status: next.status })
  }
  return { fakeFetch, calls }
}

function createTestTransport(responses) {
  const { fakeFetch, calls } = createFakeFetch(responses)
  const transport = createResendEmailTransport({
    apiKey: 're_test_key',
    baseUrl: 'https://resend.test',
    fromAddress: 'Zenvyro <no-reply@zenvyro.test>',
    replyToAddress: 'help@zenvyro.test',
    fetchImplementation: fakeFetch,
  })
  return { transport, calls }
}

async function enqueueTestEmail(payload = {}) {
  const { job } = await runInTransaction((client) =>
    enqueueEmail(client, {
      template: 'passwordReset',
      recipient: 'person@email.test',
      data: { resetLink: RESET_LINK, expiresInMinutes: 60 },
      ...payload,
    }),
  )
  return job
}

async function readStoredPayload(jobId) {
  const result = await pool.query('SELECT payload FROM jobs WHERE id = $1', [jobId])
  return result.rows[0].payload
}

describe('email templates', () => {
  it('renders every template with a subject, text and html that contain the link', () => {
    const dataByTemplate = {
      accountExists: { signInLink: 'https://app.test/sign-in', resetLink: 'https://app.test/forgot-password' },
      invitation: { invitationLink: 'https://app.test/i', businessName: 'Shop', inviterName: 'Ana', role: 'agent' },
      passwordReset: { resetLink: 'https://app.test/r', expiresInMinutes: 60 },
      emailVerification: { verificationLink: 'https://app.test/v' },
      emailChange: { confirmationLink: 'https://app.test/e', newEmail: 'new@shop.test', expiresInHours: 24 },
      emailChanged: { resetLink: 'https://app.test/f', newEmail: 'new@shop.test' },
      escalationAlert: { businessName: 'Shop', conversationLink: 'https://app.test/c', settingsLink: 'https://app.test/account' },
      conversationReply: { businessName: 'Shop', replies: ['Yes, in blue.'], chatLink: 'https://shop.test' },
      workspaceDeletionScheduled: { businessName: 'Shop', deletionDate: '15/03/2027', settingsLink: 'https://app.test/d' },
    }
    expect(Object.keys(dataByTemplate).sort()).toEqual([...EMAIL_TEMPLATE_NAMES].sort())

    for (const [template, data] of Object.entries(dataByTemplate)) {
      const email = renderEmail(template, data)
      const link = Object.values(data).find((value) => String(value).startsWith('https://'))
      expect(email.subject).toBeTruthy()
      expect(email.text).toContain(link)
      expect(email.html).toContain(link)
    }
  })

  it('escapes names in the html', () => {
    const email = renderEmail('invitation', {
      invitationLink: 'https://app.test/i?a=1&b=2',
      businessName: '<script>alert(1)</script>',
      inviterName: 'Ana "A"',
      role: 'admin',
    })
    expect(email.html).not.toContain('<script>')
    expect(email.html).toContain('&lt;script&gt;')
    expect(email.html).toContain('https://app.test/i?a=1&amp;b=2')
    expect(email.text).toContain('as an admin')
  })

  it('rejects an unknown template', () => {
    expect(() => renderEmail('nope', {})).toThrow('Unknown email template')
  })
})

describe('Resend transport', () => {
  it('posts the email with the key, the idempotency key and the reply-to address', async () => {
    const { transport, calls } = createTestTransport([{ status: 200, body: { id: 'msg_1' } }])

    const result = await transport.send({ recipient: 'a@b.test', subject: 'S', text: 'T', html: '<p>T</p>', idempotencyKey: 'k1' })

    expect(result).toEqual({ providerMessageId: 'msg_1' })
    expect(calls).toHaveLength(1)
    expect(calls[0].url).toBe('https://resend.test/emails')
    expect(calls[0].options.headers).toMatchObject({ Authorization: 'Bearer re_test_key', 'Idempotency-Key': 'k1' })
    expect(calls[0].body).toEqual({
      from: 'Zenvyro <no-reply@zenvyro.test>',
      'to': ['a@b.test'],
      subject: 'S',
      text: 'T',
      html: '<p>T</p>',
      reply_to: 'help@zenvyro.test',
    })
  })

  it.each([
    [422, false],
    [403, false],
    [429, true],
    [409, true],
    [500, true],
  ])('treats status %i as retryable: %s', async (status, isRetryable) => {
    const { transport } = createTestTransport([{ status, body: { name: 'some_error', message: 'details' } }])

    const error = await transport.send({ recipient: 'a@b.test', subject: 'S', text: 'T', html: 'H' }).catch((caught) => caught)

    expect(error).toBeInstanceOf(EmailTransportError)
    expect(error.statusCode).toBe(status)
    expect(error.isRetryable).toBe(isRetryable)
    expect(error.message).toContain('some_error: details')
    expect(error.message).not.toContain('re_test_key')
  })

  it('treats a network failure as retryable', async () => {
    const { transport } = createTestTransport([new TypeError('fetch failed')])

    const error = await transport.send({ recipient: 'a@b.test', subject: 'S', text: 'T', html: 'H' }).catch((caught) => caught)

    expect(error).toBeInstanceOf(EmailTransportError)
    expect(error.isRetryable).toBe(true)
  })
})

describe('email_delivery job', () => {
  beforeAll(async () => {
    await prepareTestDatabase()
  })

  beforeEach(async () => {
    await clearTestDatabase()
  })

  afterAll(async () => {
    await closeTestDatabase()
  })

  it('sends the email once and leaves only the template name in the job', async () => {
    const memoryTransport = createMemoryEmailTransport()
    const queue = createEmailDeliveryQueue({ getTransport: () => memoryTransport, logger: SILENT_LOGGER })
    const job = await enqueueTestEmail()

    await queue.handle(job)

    expect(memoryTransport.sentEmails).toEqual([
      expect.objectContaining({ recipient: 'person@email.test', idempotencyKey: `email-job-${job.id}` }),
    ])
    expect(memoryTransport.sentEmails[0].text).toContain(RESET_LINK)
    expect(await readStoredPayload(job.id)).toEqual({ template: 'passwordReset', isRedacted: true })

    // A repeat run (the worker died before recording success) sends nothing.
    const storedRow = await pool.query('SELECT * FROM jobs WHERE id = $1', [job.id])
    await queue.handle(toJob(storedRow.rows[0]))
    expect(memoryTransport.sentEmails).toHaveLength(1)
  })

  it('fails for good on a rejected email and wipes the payload in the permanent-failure hook', async () => {
    const rejectingTransport = {
      async send() {
        throw new EmailTransportError('Resend answered 422 (validation_error).', { statusCode: 422, isRetryable: false })
      },
    }
    const queue = createEmailDeliveryQueue({ getTransport: () => rejectingTransport, logger: SILENT_LOGGER })
    const job = await enqueueTestEmail()

    await expect(queue.handle(job)).rejects.toBeInstanceOf(PermanentJobError)
    expect((await readStoredPayload(job.id)).data.resetLink).toBe(RESET_LINK)

    await queue.onPermanentFailure(job)
    expect(await readStoredPayload(job.id)).toEqual({ template: 'passwordReset', isRedacted: true })
  })

  it('keeps the payload and retries when the provider is temporarily down', async () => {
    const failingTransport = {
      async send() {
        throw new EmailTransportError('Resend answered 503 (no details).', { statusCode: 503, isRetryable: true })
      },
    }
    const queue = createEmailDeliveryQueue({ getTransport: () => failingTransport, logger: SILENT_LOGGER })
    const job = await enqueueTestEmail()

    const error = await queue.handle(job).catch((caught) => caught)

    expect(error).toBeInstanceOf(EmailTransportError)
    expect(error).not.toBeInstanceOf(PermanentJobError)
    expect((await readStoredPayload(job.id)).recipient).toBe('person@email.test')
  })

  it('fails for good when email is off or the payload is invalid', async () => {
    const offQueue = createEmailDeliveryQueue({ getTransport: () => null, logger: SILENT_LOGGER })
    const job = await enqueueTestEmail()
    await expect(offQueue.handle(job)).rejects.toThrow('Email delivery is off')

    const memoryQueue = createEmailDeliveryQueue({ getTransport: () => createMemoryEmailTransport(), logger: SILENT_LOGGER })
    await expect(memoryQueue.handle({ ...job, payload: { template: 'nope', recipient: 'x@y.test' } })).rejects.toBeInstanceOf(
      PermanentJobError,
    )
  })

  it('refuses to queue an unknown template', async () => {
    await expect(enqueueTestEmail({ template: 'nope' })).rejects.toThrow('Unknown email template')
  })
})
