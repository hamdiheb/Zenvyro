// The shape of a draft that leaves the server (REST responses and the draft:* realtime events).
// Built from a row of findDraftForBusiness / findDraftsForConversation (current_revision is JSON).
//
// canApprove and canSendUnreviewed say which command the server would accept now, so the UI shows the right
// buttons. The server checks again on the command itself; these flags are a hint, not a permission.
export function toDraftView(draftRow) {
  const currentRevision = draftRow.current_revision ? toRevisionView(draftRow.current_revision) : null
  return {
    id: draftRow.id,
    conversationId: draftRow.conversation_id,
    authorUserId: draftRow.author_user_id,
    status: draftRow.status,
    lockVersion: draftRow.lock_version,
    currentRevisionId: draftRow.current_revision_id,
    approvedRevisionId: draftRow.approved_revision_id,
    approvedByUserId: draftRow.approved_by_user_id,
    approvedAt: draftRow.approved_at,
    discardReason: draftRow.discard_reason,
    discardedAt: draftRow.discarded_at,
    createdAt: draftRow.created_at,
    updatedAt: draftRow.updated_at,
    // The customer wrote after the message the review saw: the UI warns, it does not block.
    hasCustomerWrittenSinceReview: Boolean(draftRow.has_customer_written_since_review),
    canApprove:
      draftRow.status === 'awaiting_approval' &&
      currentRevision?.reviewStatus === 'completed' &&
      !currentRevision.isBlocking &&
      currentRevision.suggestedBody !== null,
    canSendUnreviewed:
      draftRow.status === 'review_failed' && currentRevision?.reviewStatus === 'failed' && !currentRevision.isBlocking,
    currentRevision,
  }
}

// current_revision comes from to_jsonb, so its keys are column names and its timestamps are ISO strings.
function toRevisionView(revision) {
  return {
    id: revision.id,
    revisionNumber: revision.revision_number,
    inputBody: revision.input_body,
    createdByUserId: revision.created_by_user_id,
    reviewStatus: revision.review_status,
    reviewCoverage: revision.review_coverage,
    suggestedBody: revision.suggested_body,
    verdicts: {
      grammar: revision.grammar_status,
      policy: revision.policy_status,
      tone: revision.tone_status,
    },
    issues: revision.issues ?? [],
    changes: revision.changes ?? [],
    isMeaningPreserved: revision.is_meaning_preserved,
    isBlocking: revision.is_blocking,
    reviewError: revision.review_error,
    reviewedAgainstMessageId: revision.reviewed_against_message_id,
    configVersionId: revision.config_version_id,
    createdAt: revision.created_at,
    reviewedAt: revision.reviewed_at,
  }
}
