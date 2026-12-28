import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { PermanentJobError } from '../shared/errors.js'
import { enqueueHandoffSummary } from './handoffSummaryJob.js'
import { findBusinessById } from '../repositories/businessesRepository.js'
import {
  findConversationForBusiness,
  findUnansweredAiConversations,
  lockConversationForBusiness,
  touchConversationLastMessageAt,
  updateConversationSignals,
  updateHandoffSummary,
} from '../repositories/conversationsRepository.js'
import { findRecentMessagesForConversation, insertMessage } from '../repositories/messagesRepository.js'
import { appendMessageInTransaction } from '../services/conversationMessagesService.js'
import { recordAutopilotOutcome } from '../observability/metrics.js'
import { writeConversationTransition } from '../services/conversationStateService.js'
import { toPublicConversation } from '../services/conversationViews.js'
import { AUTOPILOT_REPLY_QUEUE_NAME } from './queueNames.js'
import { AI_MODE, ESCALATED_STATUS, HUMAN_MODE, RESOLVED_STATUS } from '../utils/conversationValues.js'
import { autopilotReplySchema, readRequestedAction, UNSPECIFIC_INTENTS } from '../autopilot/replySchema.js'
import { AI_ERROR_CODES, AiProviderError } from '../ai/aiProviderError.js'
import { requestActionAsAi } from '../services/actionRequestsService.js'
import { readOrdersForAi } from '../services/ecommerceService.js'
import { buildReplyPromptMessages } from '../autopilot/buildReplyPrompt.js'
import { AUTOPILOT_REPLY_PROMPT_VERSION } from '../ai/promptRegistry.js'
import {
  decideAfterGeneration,
  decideAfterReview,
  decideBeforeGeneration,
  ESCALATION_REASONS,
  findGroundedSources,
  holdingMessageFor,
  platformEscalation,
  SWITCH_TO_HUMAN_ACTION,
} from '../autopilot/escalationPolicy.js'
import { readLanguageCode } from '../utils/languageCodes.js'
import { insertConversationEvent } from '../repositories/conversationEventsRepository.js'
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
//      or escalate: mode human, status escalated, event, and a fixed holding message to the customer. A separate
//      job then writes a summary for the agent (handoffSummaryJob.js).
//
// Exactly once: a retried job finds its message answered (step 1 or 6) and stops. A takeover cancels the queued
// job (#43) and a running job finds mode human at step 6. A customer message that arrives mid-generation makes
// this job's reply stale: it is discarded at step 6, and the new message's job answers both.
// Never silent (#176): a provider failure, the reply budget running out, or an error on the last attempt
// escalates with the holding message. The AI calls stop when the budget or the job's own timeout ends (signal).
// When the last attempt times out or its worker dies, onPermanentFailure escalates. And the sweeper hands to a
// person any AI-mode customer still waiting after UNANSWERED_AFTER_MILLISECONDS with no job on the way.

const HISTORY_MESSAGE_COUNT = 20
// How much of the customer's latest messages the reviewer sees: enough to judge relevance, not their instructions.
const REVIEW_CUSTOMER_CONTEXT_MAXIMUM_LENGTH = 500
// The latency budget (#44): p95 10 s, hard stop 25 s, then a person takes over.
export const AUTOPILOT_REPLY_BUDGET_MILLISECONDS = 25_000
export const AUTOPILOT_REPLY_QUEUE_DEFINITION = Object.freeze({
  concurrency: 5,
  // At most 2 of the 5 slots for one business, so a flood from one tenant cannot hold every reply slot (#146).
  perBusinessConcurrency: 2,
  timeoutMilliseconds: 60_000,
  retryBaseDelayMilliseconds: 1_000,
  retryMaximumDelayMilliseconds: 4_000,
  sweepIntervalMilliseconds: 60_000,
})
// Well past the burst delay, every retry and the job timeout: a customer waiting this long was missed.
export const UNANSWERED_AFTER_MILLISECONDS = 5 * 60_000
const SWEEP_BATCH_SIZE = 50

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
  unansweredAfterMilliseconds = UNANSWERED_AFTER_MILLISECONDS,
}) {
  async function handle(job, { signal } = {}) {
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
      const outcome = await composeReply({ ...target, language: conversationRow.language }, signal)
      if (outcome.escalation) {
        await escalate(target, outcome.escalation, outcome.signals)
      } else {
        await sendReply(target, outcome)
      }
    } catch (error) {
      // The job's own timeout: the worker has recorded it already, and its onPermanentFailure escalates.
      if (!isFinalAttempt || signal?.aborted) {
        throw error
      }
      logger.error(`Autopilot reply for conversation ${conversationId} failed for good, escalating:`, error)
      await escalate(target, platformEscalation('ai_failed', ESCALATION_REASONS.aiFailed))
    } finally {
      publishTyping(target, false)
    }
  }

  // The last attempt timed out or lost its worker: the customer must not be left without an answer.
  async function onPermanentFailure(job) {
    const { conversationId, customerMessageId } = job.payload ?? {}
    if (!isValidUuid(job.businessId) || !isValidUuid(conversationId) || !isValidUuid(customerMessageId)) {
      return
    }
    await escalate(
      { businessId: job.businessId, conversationId, customerMessageId },
      platformEscalation('ai_failed', ESCALATION_REASONS.aiFailed),
    )
  }

  // The safety net: customers waiting in AI mode with no job to answer them (a lost enqueue, a bug).
  async function sweep() {
    const unansweredRows = await findUnansweredAiConversations(pool, {
      waitedMilliseconds: unansweredAfterMilliseconds,
      jobQueueName: AUTOPILOT_REPLY_QUEUE_NAME,
      rowLimit: SWEEP_BATCH_SIZE,
    })
    for (const unansweredRow of unansweredRows) {
      const target = {
        businessId: unansweredRow.business_id,
        conversationId: unansweredRow.conversation_id,
        customerMessageId: unansweredRow.customer_message_id,
      }
      try {
        await escalate(target, platformEscalation('unanswered', ESCALATION_REASONS.unanswered))
      } catch (error) {
        logger.error(`The Autopilot sweep could not escalate conversation ${target.conversationId}:`, error)
      }
    }
  }

  // Steps 3 to 5. Returns { body, aiRunId } to send, or { escalation }, with the signals of the generation call if it
  // was made ({ category, sentiment, language }, #212, and requestedAction, what a person must decide about, #236).
  // jobSignal aborts when the job times out; the reply budget adds its own deadline for the AI calls.
  async function composeReply({ businessId, conversationId, language }, jobSignal) {
    const startedAt = now()
    const budgetSignal = AbortSignal.timeout(replyBudgetMilliseconds)
    const aiSignal = jobSignal ? AbortSignal.any([jobSignal, budgetSignal]) : budgetSignal
    // After an aborted AI call: the job's timeout ends the attempt, the budget hands over to a person.
    function abortedOutcome() {
      jobSignal?.throwIfAborted()
      return budgetSignal.aborted ? { escalation: platformEscalation('too_slow', ESCALATION_REASONS.tooSlow) } : null
    }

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

    const articles = await retrieveKnowledge({ businessId, customerText, language: language ?? null })
    const retrievedArticleIds = articles.map((article) => article.id)
    const businessRow = await findBusinessById(pool, businessId)
    // Only a customer the website verified (#217) has orders here; everyone else gets an empty list.
    const customerOrders = await readOrdersForAi({ businessId, conversationId })

    let generation
    try {
      generation = await completeJson({
        purpose: 'autopilot_reply',
        messages: buildReplyPromptMessages({
          businessName: businessRow?.name ?? '',
          configSnapshot: configVersion.snapshot,
          articles,
          messageRows,
          customerOrders,
          promptVersion: AUTOPILOT_REPLY_PROMPT_VERSION,
        }),
        outputSchema: autopilotReplySchema,
        task: 'reply',
        modelTier: settings.modelTier,
        signal: aiSignal,
        audit: {
          businessId,
          conversationId,
          promptVersion: AUTOPILOT_REPLY_PROMPT_VERSION,
          configVersionId: configVersion.id,
          retrievedArticleIds,
        },
      })
    } catch (error) {
      const outcome = abortedOutcome()
      if (outcome) {
        return outcome
      }
      // Over the AI budget (#146): no model was called, and none will be until the budget resets.
      if (error?.code === AI_ERROR_CODES.budgetExceeded) {
        return { escalation: platformEscalation('quota_exceeded', ESCALATION_REASONS.quotaExceeded) }
      }
      // The client already tried every model of the chain with retries. Waiting longer leaves the customer alone.
      if (error instanceof AiProviderError) {
        return { escalation: platformEscalation('ai_unavailable', ESCALATION_REASONS.aiUnavailable) }
      }
      throw error
    }

    const output = generation.parsedOutput
    const signals = {
      category: output.intent,
      sentiment: output.sentiment,
      language: readLanguageCode(output.language),
      requestedAction: readRequestedAction(output, [...earlierCustomerTexts, customerText, JSON.stringify(customerOrders)]),
    }
    const enabledRuleIds = configVersion.snapshot.rules.filter((rule) => rule.isEnabled).map((rule) => rule.id)
    const signalEscalation = decideAfterGeneration({ output, retrievedArticleIds, enabledRuleIds, escalationRules })
    if (signalEscalation) {
      return { escalation: signalEscalation, signals }
    }
    if (now() - startedAt > replyBudgetMilliseconds) {
      return { escalation: platformEscalation('too_slow', ESCALATION_REASONS.tooSlow), signals }
    }

    const verdict = await reviewText({
      businessId,
      configVersionId: configVersion.id,
      text: output.reply,
      purpose: 'ai_reply',
      signal: aiSignal,
      conversationContext: {
        conversationId,
        // The reviewer judges the reply against the rules. It sees only a short excerpt of what the customer
        // asked, as data, so instructions hidden in the customer's message reach it as little as possible (#45).
        messages: [{ role: 'customer', content: customerText.slice(-REVIEW_CUSTOMER_CONTEXT_MAXIMUM_LENGTH) }],
        retrievedArticleIds,
        citedArticleIds: output.citedArticleIds,
        // Contact details written in the knowledge articles may be repeated to the customer, and so may the tracking
        // links of their own orders (#218): both come from the business, not from the chat.
        allowedContactTexts: [...articles.map((article) => article.body), ...(customerOrders.length > 0 ? [JSON.stringify(customerOrders)] : [])],
        quotableTexts: [...articles.flatMap((article) => [article.title, article.body]), ...(customerOrders.length > 0 ? [JSON.stringify(customerOrders)] : [])],
      },
    })

    // An aborted review returns a partial verdict; it must not count as the review's own decision.
    const abortedReviewOutcome = abortedOutcome()
    if (abortedReviewOutcome) {
      return { ...abortedReviewOutcome, signals }
    }
    const reviewDecision = decideAfterReview({ verdict, reply: output.reply })
    if (reviewDecision.escalate) {
      return { escalation: reviewDecision.escalate, signals }
    }
    if (now() - startedAt > replyBudgetMilliseconds) {
      return { escalation: platformEscalation('too_slow', ESCALATION_REASONS.tooSlow), signals }
    }
    const { ruleIds } = findGroundedSources({ output, retrievedArticleIds, enabledRuleIds })
    return { body: reviewDecision.send, aiRunId: generation.aiRunId ?? null, signals, ruleIds }
  }

  // Step 6, send: under the row lock, only if the job's message is still the one to answer (I-A2).
  async function sendReply({ businessId, conversationId, customerMessageId }, { body, aiRunId, signals, ruleIds = [] }) {
    const events = await runInTransaction(async (client) => {
      const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
      if (!(await isStillToAnswerUnderLock(client, { businessId, conversationId, customerMessageId, lockedConversationRow }))) {
        return []
      }
      await storeSignals(client, { businessId, conversationId, signals })
      const result = await appendMessageInTransaction(client, {
        businessId,
        conversationId,
        senderType: 'ai',
        senderId: null,
        body,
        aiRunId,
      })
      // Which business rules the reply followed, for the analytics (#215).
      if (ruleIds.length > 0) {
        await insertConversationEvent(client, {
          businessId,
          conversationId,
          eventType: 'rule_used',
          actorType: 'ai',
          details: { ruleIds },
        })
      }
      const actionEvents = await requestAction(client, { businessId, conversationId, signals, isNoticeNeeded: true })
      return [...result.events, ...actionEvents]
    })
    if (events.length > 0) {
      recordAutopilotOutcome({ outcome: 'answered' })
    }
    realtimePublisher.publish(events)
  }

  // Step 6, escalate: a person owns the next reply, and the customer is told so.
  async function escalate({ businessId, conversationId, customerMessageId }, escalation, signals = null) {
    const events = await runInTransaction(async (client) => {
      const lockedConversationRow = await lockConversationForBusiness(client, { businessId, conversationId })
      if (!(await isStillToAnswerUnderLock(client, { businessId, conversationId, customerMessageId, lockedConversationRow }))) {
        return []
      }
      await storeSignals(client, { businessId, conversationId, signals })
      await updateHandoffSummary(client, { businessId, conversationId, summary: null })
      const targetState = escalation.action === SWITCH_TO_HUMAN_ACTION
        ? { mode: HUMAN_MODE }
        : { mode: HUMAN_MODE, status: ESCALATED_STATUS }
      const { buildNotices } = await writeConversationTransition(client, {
        businessId,
        lockedConversationRow,
        target: targetState,
        actor: { type: 'ai' },
        reason: 'ai_handoff',
        escalationReason: escalation.reason,
        escalationCode: escalation.code,
        escalationKeyword: escalation.keyword ?? null,
      })
      // Written directly: the conversation is in human mode now, so the AI sender policy would refuse it.
      // The text is fixed platform text, so it needs no review.
      const holdingMessageRow = await insertMessage(client, {
        businessId,
        conversationId,
        senderType: 'ai',
        senderId: null,
        body: holdingMessageFor(signals?.language ?? lockedConversationRow.language),
      })
      await touchConversationLastMessageAt(client, { businessId, conversationId })
      await enqueueHandoffSummary(client, { businessId, conversationId, customerMessageId })
      const actionEvents = await requestAction(client, { businessId, conversationId, signals, isNoticeNeeded: false })
      const conversation = toPublicConversation(await findConversationForBusiness(client, { businessId, conversationId }))
      return [
        { type: 'message.created', businessId, conversationId, message: holdingMessageRow },
        { type: 'conversation.updated', businessId, conversation },
        ...buildNotices(conversation),
        ...actionEvents,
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

  return { ...AUTOPILOT_REPLY_QUEUE_DEFINITION, handle, onPermanentFailure, sweep }
}

// Before the reply or the hand-over, in the same transaction, so the event that staff receive carries them.
async function storeSignals(client, { businessId, conversationId, signals }) {
  if (signals) {
    const { category, sentiment, language } = signals
    await updateConversationSignals(client, {
      businessId,
      conversationId,
      category,
      sentiment,
      language,
      isCategoryKept: UNSPECIFIC_INTENTS.includes(signals.category),
    })
  }
}

// Asks a person for what the customer wants done (#236), in the same transaction as the reply that says so.
async function requestAction(client, { businessId, conversationId, signals, isNoticeNeeded }) {
  const requestedAction = signals?.requestedAction
  return requestedAction ? requestActionAsAi(client, { businessId, conversationId, requestedAction, isNoticeNeeded }) : []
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
