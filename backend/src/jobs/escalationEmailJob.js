import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { environmentConfig } from '../config/environmentConfig.js'
import { enqueueEmail } from '../email/emailDeliveryJob.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import { findBusinessById } from '../repositories/businessesRepository.js'
import { claimEscalationEmailRecipients, isStillWaitingForPerson } from '../repositories/escalationEmailsRepository.js'
import { PermanentJobError } from '../shared/errors.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { enqueueJob } from './jobQueue.js'

// The escalation_email queue (#224): some time after a conversation needs a person, emails the assignee, or everyone who
// wants these emails, but only if no colleague has done anything with it since. Someone with the inbox open has usually
// answered by then, so most escalations send nothing.

export const ESCALATION_EMAIL_QUEUE_NAME = 'escalation_email'
export const ESCALATION_EMAIL_DELAY_MILLISECONDS = 2 * 60_000
// When many conversations are handed over at once (the AI is down), one email is enough to come and look.
export const ESCALATION_EMAIL_PAUSE_MINUTES = 10
const QUEUE_DEFINITION = Object.freeze({
  concurrency: 2,
  perBusinessConcurrency: 1,
  timeoutMilliseconds: 30_000,
  retryBaseDelayMilliseconds: 5_000,
  retryMaximumDelayMilliseconds: 60_000,
})

// Call this in the transaction of the change. actorUserId: the staff member who escalated, or null.
// No dedupe key: after a second escalation, the first job sees that a colleague acted in between and sends nothing.
export async function enqueueEscalationEmail(transactionClient, { businessId, conversationId, actorUserId }) {
  if (!isEmailDeliveryEnabled()) {
    return
  }
  await enqueueJob(transactionClient, {
    queueName: ESCALATION_EMAIL_QUEUE_NAME,
    businessId,
    payload: { conversationId, actorUserId },
    runAt: new Date(Date.now() + ESCALATION_EMAIL_DELAY_MILLISECONDS),
  })
}

export function createEscalationEmailQueue() {
  async function handle(job) {
    const { conversationId, actorUserId = null } = job.payload ?? {}
    const { businessId } = job
    if (!isValidUuid(businessId) || !isValidUuid(conversationId)) {
      throw new PermanentJobError('escalation_email job needs businessId and conversationId.')
    }
    if (!(await isStillWaitingForPerson(pool, { businessId, conversationId, jobId: job.id }))) {
      return
    }
    const businessRow = await findBusinessById(pool, businessId)
    // The recipients are marked and their emails queued together, so a retry neither loses nor repeats one.
    await runInTransaction(async (client) => {
      const recipients = await claimEscalationEmailRecipients(client, {
        businessId,
        conversationId,
        actorUserId,
        pauseMinutes: ESCALATION_EMAIL_PAUSE_MINUTES,
      })
      for (const recipient of recipients) {
        await enqueueEmail(client, {
          businessId,
          template: 'escalationAlert',
          recipient,
          data: {
            businessName: businessRow.name,
            conversationLink: `${environmentConfig.staffAppBaseUrl}/agent/conversations/${conversationId}`,
            settingsLink: `${environmentConfig.staffAppBaseUrl}/account`,
          },
        })
      }
    })
  }

  return { ...QUEUE_DEFINITION, handle }
}
