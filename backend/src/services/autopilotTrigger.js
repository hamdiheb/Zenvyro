import { enqueueJob } from '../jobs/jobQueue.js'
import { AUTOPILOT_REPLY_QUEUE_NAME } from './conversationStateMachine.js'

// How an AI reply is asked for (#44). Call it inside the transaction that saved the customer message (or handed
// the conversation to the AI), so the job commits with that write or not at all (outbox rule).
//
// One job per customer message: the dedupe key is the message id, so a retried request never adds a second job.
// The job answers only if its message is still the newest one in the conversation when it runs, so a burst of
// messages is answered once, by the job of the last message (the run delay gives the burst time to arrive).

// Waits a moment so a customer who sends three short messages in a row gets one reply to all of them.
export const AUTOPILOT_BURST_DELAY_MILLISECONDS = 2_000
// A few attempts for unexpected failures (database, a bug). Provider failures escalate instead of retrying.
const AUTOPILOT_MAXIMUM_ATTEMPT_COUNT = 3
// AI replies are customer facing and waited for, so they go before background work of the default priority.
const AUTOPILOT_PRIORITY = 50

export async function enqueueAutopilotReply(
  transactionClient,
  { businessId, conversationId, customerMessageId, delayMilliseconds = AUTOPILOT_BURST_DELAY_MILLISECONDS },
) {
  return enqueueJob(transactionClient, {
    queueName: AUTOPILOT_REPLY_QUEUE_NAME,
    businessId,
    payload: { conversationId, customerMessageId },
    dedupeKey: customerMessageId,
    runAt: new Date(Date.now() + delayMilliseconds),
    priority: AUTOPILOT_PRIORITY,
    maximumAttemptCount: AUTOPILOT_MAXIMUM_ATTEMPT_COUNT,
  })
}
