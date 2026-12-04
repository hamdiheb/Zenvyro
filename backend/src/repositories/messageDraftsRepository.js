// SQL for message_drafts and message_draft_revisions (#42). The executor is either the pool or a transaction
// client. Every query filters by business_id; composite foreign keys keep drafts, revisions, conversations and
// users inside one business.

export const ACTIVE_DRAFT_STATUSES = ['in_review', 'awaiting_approval', 'review_failed']

const DRAFT_COLUMNS_SQL = `
  message_drafts.id,
  message_drafts.business_id,
  message_drafts.conversation_id,
  message_drafts.author_user_id,
  message_drafts.status,
  message_drafts.current_revision_id,
  message_drafts.lock_version,
  message_drafts.approved_revision_id,
  message_drafts.approved_by_user_id,
  message_drafts.approved_at,
  message_drafts.discard_reason,
  message_drafts.discarded_at,
  message_drafts.created_at,
  message_drafts.updated_at`

const REVISION_COLUMNS_SQL = `
  id, business_id, draft_id, revision_number, input_body, created_by_user_id, review_status, review_coverage,
  suggested_body, grammar_status, policy_status, tone_status, issues, changes, is_meaning_preserved, is_blocking,
  review_error, reviewed_against_message_id, config_version_id, prompt_version, ai_run_id, created_at, reviewed_at`

// A draft with its current revision (as JSON) and a staleness flag: has the customer written since the
// message the review saw? Without a completed review there is nothing to be stale against.
const SELECT_DRAFT_WITH_CURRENT_REVISION = `
  SELECT ${DRAFT_COLUMNS_SQL},
         to_jsonb(current_revision.*) AS current_revision,
         (current_revision.reviewed_at IS NOT NULL AND EXISTS (
           SELECT 1 FROM messages
           WHERE messages.business_id = message_drafts.business_id
             AND messages.conversation_id = message_drafts.conversation_id
             AND messages.sender_type = 'customer'
             AND messages.id IS DISTINCT FROM current_revision.reviewed_against_message_id
             AND messages.created_at >= COALESCE(
               (SELECT reviewed_message.created_at FROM messages AS reviewed_message
                WHERE reviewed_message.business_id = current_revision.business_id
                  AND reviewed_message.id = current_revision.reviewed_against_message_id),
               '-infinity'::timestamptz)
         )) AS has_customer_written_since_review
  FROM message_drafts
  LEFT JOIN message_draft_revisions AS current_revision
    ON current_revision.business_id = message_drafts.business_id
   AND current_revision.id = message_drafts.current_revision_id`

export async function insertDraft(databaseExecutor, { businessId, conversationId, authorUserId }) {
  const result = await databaseExecutor.query(
    `INSERT INTO message_drafts (business_id, conversation_id, author_user_id)
     VALUES ($1, $2, $3)
     RETURNING id`,
    [businessId, conversationId, authorUserId],
  )
  return result.rows[0]
}

export async function insertRevision(
  databaseExecutor,
  { businessId, draftId, revisionNumber, inputBody, createdByUserId },
) {
  const result = await databaseExecutor.query(
    `INSERT INTO message_draft_revisions (business_id, draft_id, revision_number, input_body, created_by_user_id)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${REVISION_COLUMNS_SQL}`,
    [businessId, draftId, revisionNumber, inputBody, createdByUserId],
  )
  return result.rows[0]
}

export async function findDraftForBusiness(databaseExecutor, { businessId, draftId }) {
  const result = await databaseExecutor.query(
    `${SELECT_DRAFT_WITH_CURRENT_REVISION}
     WHERE message_drafts.business_id = $1 AND message_drafts.id = $2`,
    [businessId, draftId],
  )
  return result.rows[0] ?? null
}

// Locks the draft row until the transaction ends. Lock the conversation first (same order everywhere), so two
// commands on one conversation never wait for each other in opposite orders.
export async function lockDraftForBusiness(databaseExecutor, { businessId, draftId }) {
  const result = await databaseExecutor.query(
    `SELECT ${DRAFT_COLUMNS_SQL}
     FROM message_drafts
     WHERE business_id = $1 AND id = $2
     FOR UPDATE`,
    [businessId, draftId],
  )
  return result.rows[0] ?? null
}

// Drafts of one conversation, newest first. authorUserId limits them to one agent's drafts; activeOnly to the
// ones still in progress.
export async function findDraftsForConversation(
  databaseExecutor,
  { businessId, conversationId, authorUserId = null, isActiveOnly = false },
) {
  const result = await databaseExecutor.query(
    `${SELECT_DRAFT_WITH_CURRENT_REVISION}
     WHERE message_drafts.business_id = $1
       AND message_drafts.conversation_id = $2
       AND ($3::uuid IS NULL OR message_drafts.author_user_id = $3)
       AND (NOT $4::boolean OR message_drafts.status = ANY($5::text[]))
     ORDER BY message_drafts.created_at DESC, message_drafts.id DESC`,
    [businessId, conversationId, authorUserId, isActiveOnly, ACTIVE_DRAFT_STATUSES],
  )
  return result.rows
}

export async function findRevisionForBusiness(databaseExecutor, { businessId, revisionId }) {
  const result = await databaseExecutor.query(
    `SELECT ${REVISION_COLUMNS_SQL}
     FROM message_draft_revisions
     WHERE business_id = $1 AND id = $2`,
    [businessId, revisionId],
  )
  return result.rows[0] ?? null
}

// Points the draft at a new current revision and puts it back in review. Bumps lock_version.
export async function setDraftCurrentRevision(databaseExecutor, { businessId, draftId, revisionId }) {
  await databaseExecutor.query(
    `UPDATE message_drafts
     SET current_revision_id = $3, status = 'in_review', lock_version = lock_version + 1, updated_at = now()
     WHERE business_id = $1 AND id = $2`,
    [businessId, draftId, revisionId],
  )
}

// A revision whose review never ran because a newer revision replaced it.
export async function supersedeQueuedRevisions(databaseExecutor, { businessId, draftId }) {
  const result = await databaseExecutor.query(
    `UPDATE message_draft_revisions
     SET review_status = 'superseded'
     WHERE business_id = $1 AND draft_id = $2 AND review_status = 'queued'
     RETURNING id`,
    [businessId, draftId],
  )
  return result.rows.map((row) => row.id)
}

// Writes a review result once. Returns false when the revision was no longer queued (nothing is changed).
export async function recordRevisionReview(
  databaseExecutor,
  {
    businessId,
    revisionId,
    reviewStatus,
    reviewCoverage = null,
    suggestedBody = null,
    grammarStatus = null,
    policyStatus = null,
    toneStatus = null,
    issues = [],
    changes = [],
    isMeaningPreserved = null,
    isBlocking = false,
    reviewError = null,
    reviewedAgainstMessageId = null,
    configVersionId = null,
    promptVersion = null,
    aiRunId = null,
  },
) {
  const result = await databaseExecutor.query(
    `UPDATE message_draft_revisions
     SET review_status = $3, review_coverage = $4, suggested_body = $5, grammar_status = $6, policy_status = $7,
         tone_status = $8, issues = $9::jsonb, changes = $10::jsonb, is_meaning_preserved = $11, is_blocking = $12,
         review_error = $13, reviewed_against_message_id = $14, config_version_id = $15, prompt_version = $16,
         ai_run_id = $17, reviewed_at = now()
     WHERE business_id = $1 AND id = $2 AND review_status = 'queued'`,
    [
      businessId,
      revisionId,
      reviewStatus,
      reviewCoverage,
      suggestedBody,
      grammarStatus,
      policyStatus,
      toneStatus,
      JSON.stringify(issues),
      JSON.stringify(changes),
      isMeaningPreserved,
      isBlocking,
      reviewError,
      reviewedAgainstMessageId,
      configVersionId,
      promptVersion,
      aiRunId,
    ],
  )
  return result.rowCount > 0
}

export async function setDraftStatus(databaseExecutor, { businessId, draftId, status }) {
  await databaseExecutor.query(
    `UPDATE message_drafts
     SET status = $3, lock_version = lock_version + 1, updated_at = now()
     WHERE business_id = $1 AND id = $2`,
    [businessId, draftId, status],
  )
}

export async function markDraftSent(databaseExecutor, { businessId, draftId, revisionId, approvedByUserId }) {
  await databaseExecutor.query(
    `UPDATE message_drafts
     SET status = 'sent', approved_revision_id = $3, approved_by_user_id = $4, approved_at = now(),
         lock_version = lock_version + 1, updated_at = now()
     WHERE business_id = $1 AND id = $2`,
    [businessId, draftId, revisionId, approvedByUserId],
  )
}

// Discards the active drafts of a conversation (all of them, or one author's) and their queued reviews.
// Returns the discarded drafts' ids and authors, so the caller can tell each author.
export async function discardActiveDrafts(
  databaseExecutor,
  { businessId, conversationId, draftId = null, reason },
) {
  const result = await databaseExecutor.query(
    `UPDATE message_drafts
     SET status = 'discarded', discard_reason = $4, discarded_at = now(), lock_version = lock_version + 1,
         updated_at = now()
     WHERE business_id = $1 AND conversation_id = $2 AND ($3::uuid IS NULL OR id = $3)
       AND status = ANY($5::text[])
     RETURNING id, author_user_id`,
    [businessId, conversationId, draftId, reason, ACTIVE_DRAFT_STATUSES],
  )
  if (result.rows.length > 0) {
    await databaseExecutor.query(
      `UPDATE message_draft_revisions
       SET review_status = 'superseded'
       WHERE business_id = $1 AND draft_id = ANY($2::uuid[]) AND review_status = 'queued'`,
      [businessId, result.rows.map((row) => row.id)],
    )
  }
  return result.rows
}
