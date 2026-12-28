import { pool } from '../db/databasePool.js'
import { enqueueJob } from '../jobs/jobQueue.js'
import { PermanentJobError } from '../shared/errors.js'
import { redactJobPayload } from '../repositories/jobsRepository.js'
import { logger as applicationLogger } from '../observability/logger.js'
import { EMAIL_TEMPLATE_NAMES, renderEmail } from './emailTemplates.js'
import { EmailTransportError, getEmailTransport } from './emailTransport.js'
import { EMAIL_DELIVERY_QUEUE_NAME } from '../jobs/queueNames.js'

// The email_delivery queue (#200): sends one email per job, with retries.
//
// Unlike other jobs, the payload holds the data itself ({ template, recipient, data }), because a link such as an
// invitation's carries a token that is stored only as a hash and cannot be rebuilt later. So the payload is
// a secret: once the job is done (sent, or failed for good) it is replaced by { template, isRedacted: true }.
// The job id is the provider's idempotency key, so a retried job does not send twice.

const EMAIL_MAXIMUM_ATTEMPT_COUNT = 6
export const EMAIL_DELIVERY_QUEUE_DEFINITION = Object.freeze({
  concurrency: 5,
  perBusinessConcurrency: 5,
  timeoutMilliseconds: 30_000,
  retryBaseDelayMilliseconds: 5_000,
  retryMaximumDelayMilliseconds: 10 * 60_000,
})

// Adds an email to send. Pass the transaction client of the write the email is about (outbox rule).
export async function enqueueEmail(transactionClient, { businessId = null, template, recipient, data }) {
  if (!EMAIL_TEMPLATE_NAMES.includes(template)) {
    throw new Error(`Unknown email template "${template}".`)
  }
  return enqueueJob(transactionClient, {
    queueName: EMAIL_DELIVERY_QUEUE_NAME,
    businessId,
    payload: { template, recipient, data },
    maximumAttemptCount: EMAIL_MAXIMUM_ATTEMPT_COUNT,
  })
}

export function createEmailDeliveryQueue({
  getTransport = getEmailTransport,
  databaseExecutor = pool,
  logger = applicationLogger,
} = {}) {
  async function redact(job) {
    await redactJobPayload(databaseExecutor, { jobId: job.id, keptPayload: { template: job.payload?.template ?? null } })
  }

  return {
    ...EMAIL_DELIVERY_QUEUE_DEFINITION,

    async handle(job) {
      const { template, recipient, data } = job.payload ?? {}
      if (job.payload?.isRedacted) {
        // Already sent by an earlier attempt whose success was not recorded.
        return
      }
      if (!EMAIL_TEMPLATE_NAMES.includes(template) || typeof recipient !== 'string' || !recipient) {
        throw new PermanentJobError('Email job has an invalid payload.')
      }
      const transport = getTransport()
      if (!transport) {
        throw new PermanentJobError('Email delivery is off (EMAIL_PROVIDER is not set).')
      }

      const email = renderEmail(template, data ?? {})
      try {
        const { providerMessageId } = await transport.send({ recipient, ...email, idempotencyKey: `email-job-${job.id}` })
        logger.info('Email sent', { jobId: job.id, template, providerMessageId })
      } catch (error) {
        if (error instanceof EmailTransportError && !error.isRetryable) {
          throw new PermanentJobError(error.message, { cause: error })
        }
        throw error
      }
      await redact(job)
    },

    async onPermanentFailure(job) {
      logger.warn('Email could not be sent', { jobId: job.id, template: job.payload?.template })
      await redact(job)
    },
  }
}
