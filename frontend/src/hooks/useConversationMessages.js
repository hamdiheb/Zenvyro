import { useCallback, useEffect, useRef, useState } from 'react'
import { listConversationMessages } from '../api/conversationsApi.js'
import { isAbortError } from '../api/apiClient.js'
import { mergeMessagesById } from './messageListUpdates.js'

const MESSAGE_PAGE_SIZE = 50
const EMPTY_HISTORY_STATE = { conversationId: null, messages: [], olderCursor: null, errorMessage: '' }

// Loads the newest page of a conversation's messages, older pages on demand, and live appends.
// The history is "loading" until a response for the current conversation arrives.
// An older page is applied only to the conversation it was asked for (#192): switching conversation aborts the
// request, and a late answer for another conversation is dropped, so one customer's history never shows in
// another's thread.
export function useConversationMessages(conversationId) {
  const [historyState, setHistoryState] = useState(EMPTY_HISTORY_STATE)
  // The conversation whose older page is loading, or null.
  const [loadingOlderConversationId, setLoadingOlderConversationId] = useState(null)
  const olderRequestReference = useRef(null)
  const isLoadingOlder = loadingOlderConversationId !== null && loadingOlderConversationId === conversationId

  // Leaving a conversation cancels its "Load earlier messages" request.
  useEffect(() => {
    return () => {
      olderRequestReference.current?.abort()
      olderRequestReference.current = null
    }
  }, [conversationId])

  useEffect(() => {
    if (!conversationId) {
      return undefined
    }
    let isCancelled = false
    listConversationMessages(conversationId, { limit: MESSAGE_PAGE_SIZE })
      .then((messagePage) => {
        if (!isCancelled) {
          setHistoryState({
            conversationId,
            messages: messagePage.messages,
            olderCursor: messagePage.nextCursor,
            errorMessage: '',
          })
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setHistoryState({ ...EMPTY_HISTORY_STATE, conversationId, errorMessage: error.message })
        }
      })
    return () => {
      isCancelled = true
    }
  }, [conversationId])

  const isCurrentHistory = historyState.conversationId === conversationId
  const olderCursor = isCurrentHistory ? historyState.olderCursor : null

  const loadOlder = useCallback(async () => {
    if (!olderCursor || isLoadingOlder) {
      return
    }
    const requestedConversationId = conversationId
    const abortController = new AbortController()
    olderRequestReference.current = abortController
    setLoadingOlderConversationId(requestedConversationId)
    // Changes state only while that conversation is still the one in the history.
    const updateIfStillCurrent = (update) =>
      setHistoryState((currentState) =>
        currentState.conversationId === requestedConversationId ? update(currentState) : currentState,
      )
    try {
      const messagePage = await listConversationMessages(requestedConversationId, {
        cursor: olderCursor,
        limit: MESSAGE_PAGE_SIZE,
        signal: abortController.signal,
      })
      updateIfStillCurrent((currentState) => ({
        ...currentState,
        messages: mergeMessagesById(currentState.messages, messagePage.messages),
        olderCursor: messagePage.nextCursor,
      }))
    } catch (error) {
      if (!isAbortError(error)) {
        updateIfStillCurrent((currentState) => ({ ...currentState, errorMessage: error.message }))
      }
    } finally {
      if (olderRequestReference.current === abortController) {
        olderRequestReference.current = null
      }
      setLoadingOlderConversationId((loadingId) => (loadingId === requestedConversationId ? null : loadingId))
    }
  }, [conversationId, olderCursor, isLoadingOlder])

  // Ignores messages for any conversation other than the one on screen.
  const appendMessage = useCallback((message) => {
    setHistoryState((currentState) =>
      currentState.conversationId === message.conversationId
        ? { ...currentState, messages: mergeMessagesById(currentState.messages, [message]) }
        : currentState,
    )
  }, [])

  return {
    messages: isCurrentHistory ? historyState.messages : [],
    isLoading: Boolean(conversationId) && !isCurrentHistory,
    isLoadingOlder,
    hasOlder: Boolean(olderCursor),
    errorMessage: isCurrentHistory ? historyState.errorMessage : '',
    loadOlder,
    appendMessage,
  }
}
