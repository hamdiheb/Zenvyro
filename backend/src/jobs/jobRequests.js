import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import { canEmailReplies } from '../repositories/replyEmailsRepository.js'
import { enqueueJob } from './jobQueue.js'
import { ESCALATION_EMAIL_QUEUE_NAME, REPLY_EMAIL_QUEUE_NAME, WEBHOOK_DELIVERY_QUEUE_NAME } from './queueNames.js'

// How services ask for background work. The handlers that do it are in the *Job.js files, which use the services:
// keeping the two apart means neither side imports the other in a circle.

export const ESCALATION_EMAIL_DELAY_MILLISECONDS = 2 * 60_000
export const REPLY_EMAIL_DELAY_MILLISECONDS = 2 * 60_000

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

// Call this in the transaction of the reply. Each reply has its own job, without a dedupe key: the first job emails every
// unseen reply so far, and the later ones find nothing left.
export async function enqueueReplyEmail(transactionClient, { businessId, conversationId }) {
  if (!isEmailDeliveryEnabled() || !(await canEmailReplies(transactionClient, { businessId, conversationId }))) {
    return
  }
  await enqueueJob(transactionClient, {
    queueName: REPLY_EMAIL_QUEUE_NAME,
    businessId,
    payload: { conversationId },
    runAt: new Date(Date.now() + REPLY_EMAIL_DELAY_MILLISECONDS),
  })
}

// Call it in the transaction that made the delivery.
export async function enqueueWebhookDelivery(transactionClient, { businessId, deliveryId, runAt = null }) {
  await enqueueJob(transactionClient, { queueName: WEBHOOK_DELIVERY_QUEUE_NAME, businessId, payload: { deliveryId }, runAt })
}
