import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { PermanentJobError } from '../shared/errors.js'
import { toDraftView } from '../services/draftViews.js'
import { findRecentMessagesForConversation } from '../repositories/messagesRepository.js'
import {
  findDraftForBusiness,
  findRevisionForBusiness,
  lockDraftForBusiness,
  recordRevisionReview,
  setDraftStatus,
} from '../repositories/messageDraftsRepository.js'
import { logger as applicationLogger } from '../observability/logger.js'

// The draft_review queue (#42): runs the Rule Enforcement Service on one draft revision and stores the result.
//
// The job carries ids only ({ draftId, revisionId }) and reads the current data when it runs. Its result is
// stored only if the revision is still the draft's current one and still queued, so a late or repeated run of a
// superseded revision changes nothing (the job is idempotent).
//
// When the AI review cannot run (provider down, so the verdict is deterministic_only, or reviewText throws),
// the attempt fails and the job is retried. After the last attempt the revision is stored as review 'failed':
// the deterministic checks' issues are kept, and the agent may edit, or send unreviewed if the business allows
// it (Q3). Either way the author hears about it on their user room.

// How many recent messages the reviewer sees. The enforcement module trims further.
const REVIEW_CONTEXT_MESSAGE_COUNT = 6
// The latency budget of §7.4: a few attempts close together, then the agent is told and can act.
export const DRAFT_REVIEW_QUEUE_DEFINITION = Object.freeze({
  concurrency: 5,
  perBusinessConcurrency: 3,
  timeoutMilliseconds: 30_000,
  retryBaseDelayMilliseconds: 1_000,
  retryMaximumDelayMilliseconds: 4_000,
})
// Stored on the revision and shown to the agent. Never the raw error: it can carry provider details.
export const REVIEW_ERROR_CODES = Object.freeze({
  aiUnavailable: 'ai_unavailable',
  reviewError: 'review_error',
})

class AiReviewUnavailableError extends Error {
  constructor() {
    super('The AI review was unavailable; only the deterministic checks ran.')
    this.name = 'AiReviewUnavailableError'
  }
}

// reviewText: the enforcement module's function (injected, so tests can script verdicts).
// realtimePublisher: tells the author when the review is stored.
export function createDraftReviewQueue({ reviewText, realtimePublisher, logger = applicationLogger }) {
  async function handle(job, { signal } = {}) {
    const { draftId, revisionId } = job.payload ?? {}
    const businessId = job.businessId
    if (!isValidUuid(businessId) || !isValidUuid(draftId) || !isValidUuid(revisionId)) {
      throw new PermanentJobError('draft_review job needs businessId, draftId and revisionId.')
    }

    const draftRow = await findDraftForBusiness(pool, { businessId, draftId })
    const revisionRow = await findRevisionForBusiness(pool, { businessId, revisionId })
    if (!isStillWaitingForReview(draftRow, revisionRow)) {
      return
    }

    const recentMessageRows = await findRecentMessagesForConversation(pool, {
      businessId,
      conversationId: draftRow.conversation_id,
      messageCount: REVIEW_CONTEXT_MESSAGE_COUNT,
    })
    const reviewedAgainstMessageId = recentMessageRows.at(-1)?.id ?? null
    const isFinalAttempt = job.attemptCount >= job.maximumAttemptCount

    let verdict
    try {
      verdict = await reviewText({
        businessId,
        text: revisionRow.input_body,
        purpose: 'agent_draft',
        signal,
        conversationContext: {
          conversationId: draftRow.conversation_id,
          messages: recentMessageRows.map((messageRow) => ({ role: messageRow.sender_type, content: messageRow.body })),
        },
      })
    } catch (error) {
      if (!isFinalAttempt || signal?.aborted) {
        throw error
      }
      logger.error(`Draft review of revision ${revisionId} failed for good:`, error)
      await storeReviewAndNotify({
        businessId,
        draftId,
        revisionId,
        review: { reviewStatus: 'failed', reviewError: REVIEW_ERROR_CODES.reviewError, reviewedAgainstMessageId },
      })
      return
    }

    // The job timed out during the review: the worker records it, and onPermanentFailure stores the result.
    signal?.throwIfAborted()

    if (verdict.review_coverage !== 'full') {
      // A blocking result from the deterministic checks will not change with a retry: store it now.
      if (!isFinalAttempt && !verdict.is_blocking) {
        throw new AiReviewUnavailableError()
      }
      await storeReviewAndNotify({
        businessId,
        draftId,
        revisionId,
        review: {
          ...reviewFieldsFromVerdict(verdict),
          reviewStatus: 'failed',
          reviewError: REVIEW_ERROR_CODES.aiUnavailable,
          // Nothing from a partial review may be sent: only approve sends a suggestion, and it needs 'completed'.
          suggestedBody: null,
          reviewedAgainstMessageId,
        },
      })
      return
    }

    await storeReviewAndNotify({
      businessId,
      draftId,
      revisionId,
      review: { ...reviewFieldsFromVerdict(verdict), reviewStatus: 'completed', reviewedAgainstMessageId },
    })
  }

  // The last attempt timed out or lost its worker (#176): store the review as failed, so the agent is told and
  // can edit or send, instead of waiting on a review that never comes.
  async function onPermanentFailure(job) {
    const { draftId, revisionId } = job.payload ?? {}
    const businessId = job.businessId
    if (!isValidUuid(businessId) || !isValidUuid(draftId) || !isValidUuid(revisionId)) {
      return
    }
    const draftRow = await findDraftForBusiness(pool, { businessId, draftId })
    if (!draftRow) {
      return
    }
    const [newestMessageRow] = await findRecentMessagesForConversation(pool, {
      businessId,
      conversationId: draftRow.conversation_id,
      messageCount: 1,
    })
    await storeReviewAndNotify({
      businessId,
      draftId,
      revisionId,
      review: { reviewStatus: 'failed', reviewError: REVIEW_ERROR_CODES.reviewError, reviewedAgainstMessageId: newestMessageRow?.id ?? null },
    })
  }

  // Stores the review only if the revision is still current and queued, moves the draft on, and after COMMIT
  // tells the author. Returns without doing anything when the agent edited or discarded the draft meanwhile.
  async function storeReviewAndNotify({ businessId, draftId, revisionId, review }) {
    const isReviewFailed = review.reviewStatus === 'failed'
    const draftView = await runInTransaction(async (client) => {
      const lockedDraftRow = await lockDraftForBusiness(client, { businessId, draftId })
      if (!lockedDraftRow || lockedDraftRow.status !== 'in_review' || lockedDraftRow.current_revision_id !== revisionId) {
        return null
      }
      const isRecorded = await recordRevisionReview(client, { businessId, revisionId, ...review })
      if (!isRecorded) {
        return null
      }
      await setDraftStatus(client, {
        businessId,
        draftId,
        status: isReviewFailed ? 'review_failed' : 'awaiting_approval',
      })
      return toDraftView(await findDraftForBusiness(client, { businessId, draftId }))
    })

    if (draftView) {
      realtimePublisher.publish([
        {
          type: isReviewFailed ? 'draft.review_failed' : 'draft.review_completed',
          businessId,
          userId: draftView.authorUserId,
          draft: draftView,
        },
      ])
    }
  }

  return { ...DRAFT_REVIEW_QUEUE_DEFINITION, handle, onPermanentFailure }
}

function isStillWaitingForReview(draftRow, revisionRow) {
  return Boolean(
    draftRow &&
      revisionRow &&
      draftRow.status === 'in_review' &&
      draftRow.current_revision_id === revisionRow.id &&
      revisionRow.review_status === 'queued',
  )
}

function reviewFieldsFromVerdict(verdict) {
  return {
    reviewCoverage: verdict.review_coverage,
    suggestedBody: verdict.suggestion,
    grammarStatus: verdict.grammar_status,
    policyStatus: verdict.policy_status,
    toneStatus: verdict.tone_status,
    issues: verdict.issues,
    changes: verdict.changes,
    isMeaningPreserved: verdict.is_meaning_preserved,
    isBlocking: verdict.is_blocking,
    configVersionId: verdict.config_version_id,
    promptVersion: verdict.prompt_version,
    aiRunId: verdict.ai_run_id,
  }
}
