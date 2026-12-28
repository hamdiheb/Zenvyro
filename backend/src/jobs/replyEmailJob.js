import { runInTransaction } from '../db/runInTransaction.js'
import { enqueueEmail } from '../email/emailDeliveryJob.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import {
  canEmailReplies,
  findUnseenStaffReplies,
  lockReplyEmailTarget,
  markRepliesEmailed,
} from '../repositories/replyEmailsRepository.js'
import { PermanentJobError } from '../shared/errors.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { enqueueJob } from './jobQueue.js'

// The reply_email queue (#228): two minutes after a person of the team replied, emails the reply to the visitor, but only
// when their chat has not been connected since. Off until the business switches it on (widget_settings.email_replies).
//
// Only replies written by a person are emailed, never the AI's. Nobody checked that the address belongs to the visitor,
// so the chat must not be a way to make Zenvyro write to a stranger by itself.

export const REPLY_EMAIL_QUEUE_NAME = 'reply_email'
export const REPLY_EMAIL_DELAY_MILLISECONDS = 2 * 60_000
const QUEUE_DEFINITION = Object.freeze({
  concurrency: 2,
  perBusinessConcurrency: 1,
  timeoutMilliseconds: 30_000,
  retryBaseDelayMilliseconds: 5_000,
  retryMaximumDelayMilliseconds: 60_000,
})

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

// The website's address goes into the email only when the business listed it: anyone can claim any address when a chat
// starts, and a link we send must not lead to a website the business does not know.
function readChatLink({ is_live: isLive, embed_origin: embedOrigin, allowed_widget_origins: allowedOrigins }) {
  return isLive && allowedOrigins.includes(embedOrigin) ? embedOrigin : null
}

export function createReplyEmailQueue() {
  async function handle(job) {
    const { conversationId } = job.payload ?? {}
    const { businessId } = job
    if (!isValidUuid(businessId) || !isValidUuid(conversationId)) {
      throw new PermanentJobError('reply_email job needs businessId and conversationId.')
    }
    await runInTransaction(async (client) => {
      const target = await lockReplyEmailTarget(client, { businessId, conversationId })
      const replies = target ? await findUnseenStaffReplies(client, { businessId, conversationId }) : []
      if (replies.length === 0) {
        return
      }
      await markRepliesEmailed(client, { businessId, conversationId, throughSequence: replies.at(-1).sequence_number })
      await enqueueEmail(client, {
        businessId,
        template: 'conversationReply',
        recipient: target.email,
        data: {
          businessName: target.business_name,
          replies: replies.map((reply) => reply.body),
          chatLink: readChatLink(target),
        },
      })
    })
  }

  return { ...QUEUE_DEFINITION, handle }
}
