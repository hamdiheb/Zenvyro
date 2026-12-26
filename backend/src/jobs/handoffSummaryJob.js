import { AiProviderError, AI_ERROR_CODES } from '../ai/aiProviderError.js'
import { loadAutopilotPrompt, trimConversationHistory } from '../autopilot/buildReplyPrompt.js'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import {
  findConversationForBusiness,
  lockConversationForBusiness,
  updateHandoffSummary,
} from '../repositories/conversationsRepository.js'
import { findRecentMessagesForConversation } from '../repositories/messagesRepository.js'
import { HUMAN_MODE, RESOLVED_STATUS } from '../services/conversationStateMachine.js'
import { toPublicConversation } from '../services/conversationViews.js'
import { PermanentJobError } from '../shared/errors.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { enqueueJob } from './jobQueue.js'

// The handoff_summary queue (#213): after the AI hands a conversation to a person, writes a short note for the agent.
// The hand-over only queues this job and never waits for it. When the AI cannot write the note, there is none and the
// agent reads the conversation, as before.

export const HANDOFF_SUMMARY_QUEUE_NAME = 'handoff_summary'
export const HANDOFF_SUMMARY_PROMPT_VERSION = 'handoffSummary.v1'
const HISTORY_MESSAGE_COUNT = 20
// A shorter conversation is read faster than a summary of it, and the AI call costs money.
const MINIMUM_CONVERSATION_LENGTH = 300
const SUMMARY_MAXIMUM_LENGTH = 1_000
// Often the hand-over happened because the AI was down, so the retries are spread over some minutes.
const MAXIMUM_ATTEMPT_COUNT = 4
const QUEUE_DEFINITION = Object.freeze({
  concurrency: 2,
  perBusinessConcurrency: 1,
  timeoutMilliseconds: 60_000,
  retryBaseDelayMilliseconds: 30_000,
  retryMaximumDelayMilliseconds: 5 * 60_000,
})

const summaryJsonSchema = {
  type: 'object',
  properties: { summary: { type: 'string', maxLength: SUMMARY_MAXIMUM_LENGTH } },
  required: ['summary'],
  additionalProperties: false,
}

// Call this in the transaction of the hand-over. customerMessageId: the message the AI did not answer.
export async function enqueueHandoffSummary(transactionClient, { businessId, conversationId, customerMessageId }) {
  await enqueueJob(transactionClient, {
    queueName: HANDOFF_SUMMARY_QUEUE_NAME,
    businessId,
    payload: { conversationId },
    dedupeKey: customerMessageId,
    maximumAttemptCount: MAXIMUM_ATTEMPT_COUNT,
  })
}

// completeJson and getActiveConfig are injected, so tests script them.
export function createHandoffSummaryQueue({ completeJson, getActiveConfig, realtimePublisher }) {
  async function handle(job, { signal } = {}) {
    const { conversationId } = job.payload ?? {}
    const businessId = job.businessId
    if (!isValidUuid(businessId) || !isValidUuid(conversationId)) {
      throw new PermanentJobError('handoff_summary job needs businessId and conversationId.')
    }

    const conversationRow = await findConversationForBusiness(pool, { businessId, conversationId })
    if (!isWaitingForPerson(conversationRow)) {
      return
    }
    const messageRows = await findRecentMessagesForConversation(pool, { businessId, conversationId, messageCount: HISTORY_MESSAGE_COUNT })
    const conversation = trimConversationHistory(messageRows)
    if (conversation.reduce((length, message) => length + message.content.length, 0) < MINIMUM_CONVERSATION_LENGTH) {
      return
    }

    const summary = await writeSummary({ businessId, conversationId, conversation, signal })
    if (!summary) {
      return
    }
    const events = await runInTransaction(async (client) => {
      const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
      if (!isWaitingForPerson(lockedConversationRow)) {
        return []
      }
      await updateHandoffSummary(client, { businessId, conversationId, summary })
      const updatedRow = await findConversationForBusiness(client, { businessId, conversationId })
      return [{ type: 'conversation.updated', businessId, conversation: toPublicConversation(updatedRow) }]
    })
    realtimePublisher.publish(events)
  }

  async function writeSummary({ businessId, conversationId, conversation, signal }) {
    const configVersion = await getActiveConfig({ businessId })
    try {
      const { parsedOutput } = await completeJson({
        purpose: 'handoff_summary',
        task: 'summary',
        modelTier: configVersion?.snapshot.settings.modelTier,
        messages: [
          { role: 'system', content: loadAutopilotPrompt(HANDOFF_SUMMARY_PROMPT_VERSION) },
          { role: 'user', content: JSON.stringify({ conversation }) },
        ],
        jsonSchema: summaryJsonSchema,
        signal,
        audit: {
          businessId,
          conversationId,
          promptVersion: HANDOFF_SUMMARY_PROMPT_VERSION,
          configVersionId: configVersion?.id ?? null,
        },
      })
      return parsedOutput.summary.trim()
    } catch (error) {
      // Over the AI budget (#146): a retry in a few minutes would be refused too.
      if (error instanceof AiProviderError && error.code === AI_ERROR_CODES.budgetExceeded) {
        return ''
      }
      throw error
    }
  }

  return { ...QUEUE_DEFINITION, handle }
}

// The note is for the person who takes over. Nobody needs it once the AI has the conversation back or it is resolved.
function isWaitingForPerson(conversationRow) {
  return Boolean(conversationRow) && conversationRow.mode === HUMAN_MODE && conversationRow.status !== RESOLVED_STATUS
}
