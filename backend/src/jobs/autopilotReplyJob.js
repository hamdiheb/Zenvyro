import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { PermanentJobError } from './jobWorker.js'
import { findBusinessById } from '../repositories/businessesRepository.js'
import {
  findConversationForBusiness,
  lockConversationForBusiness,
  touchConversationLastMessageAt,
} from '../repositories/conversationsRepository.js'
import { findRecentMessagesForConversation, insertMessage } from '../repositories/messagesRepository.js'
import { appendMessageInTransaction } from '../services/conversationMessagesService.js'
import { recordAutopilotOutcome } from '../observability/metrics.js'
import { applyConversationTransition } from '../services/conversationStateService.js'
import { toPublicConversation } from '../services/conversationViews.js'
import { AI_MODE, ESCALATED_STATUS, HUMAN_MODE, RESOLVED_STATUS } from '../services/conversationStateMachine.js'
import { autopilotReplyJsonSchema } from '../autopilot/replySchema.js'
import { AUTOPILOT_REPLY_PROMPT_VERSION, buildReplyPromptMessages } from '../autopilot/buildReplyPrompt.js'
import {
  decideAfterGeneration,
  decideAfterReview,
  decideBeforeGeneration,
  ESCALATION_REASONS,
  HOLDING_MESSAGE,
  platformEscalation,
  SWITCH_TO_HUMAN_ACTION,
} from '../autopilot/escalationPolicy.js'
import { logger as applicationLogger } from '../observability/logger.js'

// The autopilot_reply queue (#44): writes, checks and sends one AI reply to a customer message, or hands the
// conversation to a person. The job carries ids only ({ conversationId, customerMessageId }) and reads the
// current data when it runs.
//
//   1. Still to answer? Mode ai, not resolved, and the job's customer message is still the newest message.
//      Otherwise stop: a newer message has its own job, or a person owns the reply, or it was answered already.
//   2. Tell the room the AI is typing.
//   3. Business keyword rules and repetition, before any AI call.
//   4. Knowledge retrieval (this business only), then one generation call: reply + intent + signals.
//   5. Escalation policy over the signals (a factual reply must follow an enabled business rule or a retrieved
//      article), then the shared Rule Enforcement review (#41) of the reply.
//   6. Under the conversation's row lock, re-check step 1 (I-A2) and insert the reply (unique ai_run_id, I-A3),
//      or escalate: mode human, status escalated, event, and a fixed holding message to the customer.
//
// Exactly once: a retried job finds its message answered (step 1 or 6) and stops. A takeover cancels the queued
// job (#43) and a running job finds mode human at step 6. A customer message that arrives mid-generation makes
// this job's reply stale: it is discarded at step 6, and the new message's job answers both.
// Never silent: a provider failure, a timeout or an error on the last attempt escalates with the holding message.

const HISTORY_MESSAGE_COUNT = 20
// How much of the customer's latest messages the reviewer sees: enough to judge relevance, not their instructions.
const REVIEW_CUSTOMER_CONTEXT_MAXIMUM_LENGTH = 500
// The latency budget (#44): p95 10 s, hard stop 25 s, then a person takes over.
export const AUTOPILOT_REPLY_BUDGET_MILLISECONDS = 25_000
export const AUTOPILOT_REPLY_QUEUE_DEFINITION = Object.freeze({
  concurrency: 5,
  perBusinessConcurrency: 3,
  timeoutMilliseconds: 60_000,
  retryBaseDelayMilliseconds: 1_000,
  retryMaximumDelayMilliseconds: 4_000,
})

// completeJson, reviewText, getActiveConfig and retrieveKnowledge are injected, so tests script them.
export function createAutopilotReplyQueue({
  completeJson,
  reviewText,
  getActiveConfig,
  retrieveKnowledge,
  realtimePublisher,
  logger = applicationLogger,
  now = Date.now,
  replyBudgetMilliseconds = AUTOPILOT_REPLY_BUDGET_MILLISECONDS,
}) {
  async function handle(job) {
    const { conversationId, customerMessageId } = job.payload ?? {}
    const businessId = job.businessId
    if (!isValidUuid(businessId) || !isValidUuid(conversationId) || !isValidUuid(customerMessageId)) {
      throw new PermanentJobError('autopilot_reply job needs businessId, conversationId and customerMessageId.')
    }
    const target = { businessId, conversationId, customerMessageId }

    const conversationRow = await findConversationForBusiness(pool, { businessId, conversationId })
    const [newestMessageRow] = await findRecentMessagesForConversation(pool, { businessId, conversationId, messageCount: 1 })
    if (!isStillToAnswer(conversationRow, newestMessageRow, customerMessageId)) {
      return
    }

    const isFinalAttempt = job.attemptCount >= job.maximumAttemptCount
    publishTyping(target, true)
    try {
      const outcome = await composeReply(target)
      if (outcome.escalation) {
        await escalate(target, outcome.escalation)
      } else {
        await sendReply(target, outcome)
      }
    } catch (error) {
      if (!isFinalAttempt) {
        throw error
      }
      logger.error(`Autopilot reply for conversation ${conversationId} failed for good, escalating:`, error)
      await escalate(target, platformEscalation('ai_failed', ESCALATION_REASONS.aiFailed))
    } finally {
      publishTyping(target, false)
    }
  }

  // Steps 3 to 5. Returns { body, aiRunId } to send, or { escalation }.
  async function composeReply({ businessId, conversationId }) {
    const startedAt = now()
    const configVersion = await getActiveConfig({ businessId })
    if (!configVersion) {
      return { escalation: platformEscalation('not_configured', ESCALATION_REASONS.notConfigured) }
    }
    const { settings } = configVersion.snapshot
    const escalationRules = settings.escalationRules ?? []

    const messageRows = await findRecentMessagesForConversation(pool, { businessId, conversationId, messageCount: HISTORY_MESSAGE_COUNT })
    const { pendingCustomerTexts, earlierCustomerTexts } = splitCustomerTexts(messageRows)
    const customerText = pendingCustomerTexts.join('\n')

    const earlyEscalation = decideBeforeGeneration({ customerText, earlierCustomerTexts, escalationRules })
    if (earlyEscalation) {
      return { escalation: earlyEscalation }
    }

    const articles = await retrieveKnowledge({ businessId, customerText })
    const retrievedArticleIds = articles.map((article) => article.id)
    const businessRow = await findBusinessById(pool, businessId)

    let generation
    try {
      generation = await completeJson({
        purpose: 'autopilot_reply',
        messages: buildReplyPromptMessages({
          businessName: businessRow?.name ?? '',
          configSnapshot: configVersion.snapshot,
          articles,
          messageRows,
          promptVersion: AUTOPILOT_REPLY_PROMPT_VERSION,
        }),
        jsonSchema: autopilotReplyJsonSchema,
        modelTier: 'reply',
        audit: {
          businessId,
          conversationId,
          promptVersion: AUTOPILOT_REPLY_PROMPT_VERSION,
          configVersionId: configVersion.id,
          retrievedArticleIds,
        },
      })
    } catch (error) {
      // The client already tried every model of the chain with retries. Waiting longer leaves the customer alone.
      if (error?.name === 'AiProviderError') {
        return { escalation: platformEscalation('ai_unavailable', ESCALATION_REASONS.aiUnavailable) }
      }
      throw error
    }

    const output = generation.parsedOutput
    const enabledRuleIds = configVersion.snapshot.rules.filter((rule) => rule.isEnabled).map((rule) => rule.id)
    const signalEscalation = decideAfterGeneration({ output, retrievedArticleIds, enabledRuleIds, escalationRules })
    if (signalEscalation) {
      return { escalation: signalEscalation }
    }
    if (now() - startedAt > replyBudgetMilliseconds) {
      return { escalation: platformEscalation('too_slow', ESCALATION_REASONS.tooSlow) }
    }

    const verdict = await reviewText({
      businessId,
      configVersionId: configVersion.id,
      text: output.reply,
      purpose: 'ai_reply',
      conversationContext: {
        conversationId,
        // The reviewer judges the reply against the rules. It sees only a short excerpt of what the customer
        // asked, as data, so instructions hidden in the customer's message reach it as little as possible (#45).
        messages: [{ role: 'customer', content: customerText.slice(-REVIEW_CUSTOMER_CONTEXT_MAXIMUM_LENGTH) }],
        retrievedArticleIds,
        citedArticleIds: output.citedArticleIds,
        // Contact details written in the knowledge articles may be repeated to the customer.
        allowedContactTexts: articles.map((article) => article.body),
      },
    })

    const reviewDecision = decideAfterReview({ verdict, reply: output.reply })
    if (reviewDecision.escalate) {
      return { escalation: reviewDecision.escalate }
    }
    if (now() - startedAt > replyBudgetMilliseconds) {
      return { escalation: platformEscalation('too_slow', ESCALATION_REASONS.tooSlow) }
    }
    return { body: reviewDecision.send, aiRunId: generation.aiRunId ?? null }
  }

  // Step 6, send: under the row lock, only if the job's message is still the one to answer (I-A2).
  async function sendReply({ businessId, conversationId, customerMessageId }, { body, aiRunId }) {
    const events = await runInTransaction(async (client) => {
      const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
      if (!(await isStillToAnswerUnderLock(client, { businessId, conversationId, customerMessageId, lockedConversationRow }))) {
        return []
      }
      const result = await appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: 'ai',
        senderId: null,
        body,
        aiRunId,
      })
      return result.events
    })
    if (events.length > 0) {
      recordAutopilotOutcome({ outcome: 'answered' })
    }
    realtimePublisher.publish(events)
  }

  // Step 6, escalate: a person owns the next reply, and the customer is told so.
  async function escalate({ businessId, conversationId, customerMessageId }, escalation) {
    const events = await runInTransaction(async (client) => {
      const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
      if (!(await isStillToAnswerUnderLock(client, { businessId, conversationId, customerMessageId, lockedConversationRow }))) {
        return []
      }
      const targetState = escalation.action === SWITCH_TO_HUMAN_ACTION
        ? { mode: HUMAN_MODE }
        : { mode: HUMAN_MODE, status: ESCALATED_STATUS }
      await applyConversationTransition(client, {
        businessId,
        lockedConversationRow,
        target: targetState,
        actor: { type: 'ai' },
        reason: 'ai_handoff',
        escalationReason: escalation.reason,
      })
      // Written directly: the conversation is in human mode now, so the AI sender policy would refuse it.
      // The text is fixed platform text, so it needs no review.
      const holdingMessageRow = await insertMessage(client, {
        businessId,
        conversationId,
        senderType: 'ai',
        senderId: null,
        body: HOLDING_MESSAGE,
      })
      await touchConversationLastMessageAt(client, { businessId, conversationId })
      const conversation = toPublicConversation(await findConversationForBusiness(client, { businessId, conversationId }))
      return [
        { type: 'message.created', businessId, conversationId, message: holdingMessageRow },
        { type: 'conversation.updated', businessId, conversation },
      ]
    })
    if (events.length > 0) {
      logger.log?.(`Autopilot escalated conversation ${conversationId}: ${escalation.code}`)
      recordAutopilotOutcome({ outcome: 'escalated', code: escalation.code })
    }
    realtimePublisher.publish(events)
  }

  function publishTyping({ businessId, conversationId }, isTyping) {
    realtimePublisher.publish([{ type: 'conversation.ai_typing', businessId, conversationId, isTyping }])
  }

  return { ...AUTOPILOT_REPLY_QUEUE_DEFINITION, handle }
}

function isStillToAnswer(conversationRow, newestMessageRow, customerMessageId) {
  return Boolean(
    conversationRow &&
      conversationRow.mode === AI_MODE &&
      conversationRow.status !== RESOLVED_STATUS &&
      newestMessageRow?.id === customerMessageId,
  )
}

// I-A2 under the lock: still AI mode, not resolved, and no message (a newer customer message or any reply)
// came after the job's customer message. Messages are written under this same lock, so the answer holds until
// COMMIT.
async function isStillToAnswerUnderLock(client, { businessId, conversationId, customerMessageId, lockedConversationRow }) {
  if (!lockedConversationRow || lockedConversationRow.mode !== AI_MODE || lockedConversationRow.status === RESOLVED_STATUS) {
    return false
  }
  const [newestMessageRow] = await findRecentMessagesForConversation(client, { businessId, conversationId, messageCount: 1 })
  return newestMessageRow?.id === customerMessageId
}

// The customer messages since the last reply (the ones being answered now), and the customer's earlier ones.
function splitCustomerTexts(messageRows) {
  const pendingCustomerTexts = []
  let index = messageRows.length - 1
  for (; index >= 0 && messageRows[index].sender_type === 'customer'; index -= 1) {
    pendingCustomerTexts.unshift(messageRows[index].body)
  }
  const earlierCustomerTexts = messageRows
    .slice(0, index + 1)
    .filter((messageRow) => messageRow.sender_type === 'customer')
    .map((messageRow) => messageRow.body)
  return { pendingCustomerTexts, earlierCustomerTexts }
}
