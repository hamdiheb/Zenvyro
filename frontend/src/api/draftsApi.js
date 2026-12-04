import { requestJson, buildQueryString } from './apiClient.js'

// Human Copilot: an agent's reply is a draft that the AI reviews. Nothing reaches the customer until the
// agent approves it (the server enforces this). A draft holds revisions; the latest one is its currentRevision.
const CONVERSATIONS_BASE_PATH = '/api/conversations'
const DRAFTS_BASE_PATH = '/api/drafts'

// Starts a review. Returns { draft } with status in_review; the review runs in the background.
export function createDraft(conversationId, body) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/drafts`, { method: 'POST', body: { body } })
}

// The caller's open drafts in one conversation (mine=true). Open means in_review, awaiting_approval or review_failed.
export function listConversationDrafts(conversationId, { mine = true } = {}) {
  return requestJson(`${CONVERSATIONS_BASE_PATH}/${conversationId}/drafts${buildQueryString({ mine })}`)
}

export function getDraft(draftId) {
  return requestJson(`${DRAFTS_BASE_PATH}/${draftId}`)
}

// An edited version of the same draft. baseRevisionId must be the revision that was edited.
export function submitDraftRevision(draftId, { body, baseRevisionId }) {
  return requestJson(`${DRAFTS_BASE_PATH}/${draftId}/revisions`, { method: 'POST', body: { body, baseRevisionId } })
}

// Sends the revision's stored AI suggestion. Returns { message, draft }.
export function approveDraft(draftId, revisionId) {
  return requestJson(`${DRAFTS_BASE_PATH}/${draftId}/approve`, { method: 'POST', body: { revisionId } })
}

// Sends the agent's own text when the review failed and the business policy allows it. Recorded in the audit trail.
export function sendDraftUnreviewed(draftId, revisionId) {
  return requestJson(`${DRAFTS_BASE_PATH}/${draftId}/send-unreviewed`, { method: 'POST', body: { revisionId } })
}

export function discardDraft(draftId) {
  return requestJson(`${DRAFTS_BASE_PATH}/${draftId}/discard`, { method: 'POST' })
}
