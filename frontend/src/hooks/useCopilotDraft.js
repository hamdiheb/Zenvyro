import { useCallback, useEffect, useState } from 'react'
import {
  approveDraft,
  createDraft,
  discardDraft,
  getDraft,
  listConversationDrafts,
  sendDraftUnreviewed,
  submitDraftRevision,
} from '../api/draftsApi.js'
import { DRAFT_REVIEW_COMPLETED_EVENT, DRAFT_REVIEW_FAILED_EVENT } from './realtimeEventNames.js'
import { useRealtimeEventListener } from './useRealtimeSocket.js'

const POLL_INTERVAL_MILLISECONDS = 2500
const CONFLICT_STATUS_CODE = 409

// The signed-in agent's open Copilot draft in one conversation, and the actions on it.
// The review result arrives on the socket (draft:review_completed / draft:review_failed); while a review is
// running the draft is also polled every 2.5 seconds, so a missed event never leaves the panel waiting.
//
// Props: conversationId, mode and status (a change of either can discard drafts on the server without any
// event to the author, so the drafts are fetched again), realtimeSocket, and the callbacks
// onMessageSent(message) and onError(error), which the page uses for the thread and for toasts.
export function useCopilotDraft({ conversationId, mode, status, realtimeSocket, onMessageSent, onError }) {
  const [draftState, setDraftState] = useState({ conversationId: null, draft: null })
  const [isEditing, setIsEditing] = useState(false)
  const [isWorking, setIsWorking] = useState(false)

  const storeDraft = useCallback((draft) => {
    setDraftState({ conversationId: draft?.conversationId ?? null, draft })
  }, [])

  const isCopilotActive = Boolean(conversationId) && mode === 'human' && status !== 'resolved'

  // Fetches the open draft again. The caller's own drafts only (mine=true).
  const reloadDraft = useCallback(async () => {
    if (!conversationId) {
      return
    }
    try {
      const draftsResponse = await listConversationDrafts(conversationId, { mine: true })
      const openDraft = draftsResponse.drafts[0] || null
      setDraftState({ conversationId, draft: openDraft })
      if (!openDraft) {
        setIsEditing(false)
      }
    } catch {
      // The panel then simply stays empty; the next change reloads it.
    }
  }, [conversationId])

  useEffect(() => {
    if (!isCopilotActive) {
      return undefined
    }
    let isCancelled = false
    listConversationDrafts(conversationId, { mine: true })
      .then((draftsResponse) => {
        if (!isCancelled) {
          setDraftState({ conversationId, draft: draftsResponse.drafts[0] || null })
          setIsEditing(false)
        }
      })
      .catch(() => {})
    return () => {
      isCancelled = true
    }
  }, [conversationId, isCopilotActive])

  const currentDraft = isCopilotActive && draftState.conversationId === conversationId ? draftState.draft : null
  const currentDraftId = currentDraft?.id
  const isReviewRunning = currentDraft?.status === 'in_review'

  // Safety net while a review runs.
  useEffect(() => {
    if (!isReviewRunning) {
      return undefined
    }
    const pollTimer = setInterval(() => {
      getDraft(currentDraftId)
        .then((draftResponse) => storeDraft(draftResponse.draft))
        .catch(() => {})
    }, POLL_INTERVAL_MILLISECONDS)
    return () => clearInterval(pollTimer)
  }, [isReviewRunning, currentDraftId, storeDraft])

  const applyReviewEvent = useCallback(
    (reviewEvent) => {
      if (reviewEvent?.draft && reviewEvent.draft.id === currentDraftId) {
        storeDraft(reviewEvent.draft)
      }
    },
    [currentDraftId, storeDraft],
  )
  useRealtimeEventListener(realtimeSocket, DRAFT_REVIEW_COMPLETED_EVENT, applyReviewEvent)
  useRealtimeEventListener(realtimeSocket, DRAFT_REVIEW_FAILED_EVENT, applyReviewEvent)

  // Runs one request. A 409 means the draft changed or was discarded elsewhere, so it is reloaded.
  const runAction = useCallback(
    async (requestAction) => {
      setIsWorking(true)
      try {
        return await requestAction()
      } catch (error) {
        if (error.statusCode === CONFLICT_STATUS_CODE || error.statusCode === 422) {
          reloadDraft()
        }
        onError(error)
        return null
      } finally {
        setIsWorking(false)
      }
    },
    [onError, reloadDraft],
  )

  // Sends the text for review: a new draft, or a new revision of the one being edited.
  const submitForReview = useCallback(
    async (replyText) => {
      const draftResponse = await runAction(() =>
        currentDraft
          ? submitDraftRevision(currentDraft.id, { body: replyText, baseRevisionId: currentDraft.currentRevisionId })
          : createDraft(conversationId, replyText),
      )
      if (!draftResponse) {
        return false
      }
      storeDraft(draftResponse.draft)
      setIsEditing(false)
      return true
    },
    [conversationId, currentDraft, runAction, storeDraft],
  )

  const sendResult = useCallback(
    async (requestSend) => {
      const sendResponse = await runAction(requestSend)
      if (!sendResponse) {
        return false
      }
      storeDraft(null)
      setIsEditing(false)
      onMessageSent(sendResponse.message)
      return true
    },
    [onMessageSent, runAction, storeDraft],
  )

  const approve = useCallback(
    () => sendResult(() => approveDraft(currentDraft.id, currentDraft.currentRevisionId)),
    [currentDraft, sendResult],
  )

  const sendUnreviewed = useCallback(
    () => sendResult(() => sendDraftUnreviewed(currentDraft.id, currentDraft.currentRevisionId)),
    [currentDraft, sendResult],
  )

  const discard = useCallback(async () => {
    const discardResponse = await runAction(() => discardDraft(currentDraft.id))
    if (discardResponse) {
      storeDraft(null)
      setIsEditing(false)
    }
  }, [currentDraft, runAction, storeDraft])

  return {
    draft: currentDraft,
    isEditing,
    isWorking,
    startEditing: () => setIsEditing(true),
    stopEditing: () => setIsEditing(false),
    submitForReview,
    approve,
    sendUnreviewed,
    discard,
    reloadDraft,
  }
}
