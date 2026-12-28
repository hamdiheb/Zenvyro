import { useCallback, useEffect, useRef, useState } from 'react'
import { listConversationEvents } from '../api/conversationsApi.js'

const EMPTY_STATE = { conversationId: null, events: [], nextCursor: null, errorMessage: '' }

// After a refresh, keeps the older pages already on screen when the new page connects to them. With a gap in between
// (more than one page of new events) only the new page is shown, and the rest loads again on request.
function mergeNewestPage(current, conversationId, page) {
  const nextCursor = page.nextCursor ?? null
  const overlapIndex = current.conversationId === conversationId && page.events.length > 0
    ? current.events.findIndex((event) => event.id === page.events[0].id)
    : -1
  return overlapIndex > 0
    ? { ...current, events: [...current.events.slice(0, overlapIndex), ...page.events], errorMessage: '' }
    : { conversationId, events: page.events, nextCursor, errorMessage: '' }
}

// The audit trail of one conversation, newest page first (#187). It loads again when refreshKey changes (the page
// passes the conversation's updatedAt, so every takeover, status change or sent draft shows up).
export function useConversationEvents(conversationId, refreshKey) {
  const [eventsState, setEventsState] = useState(EMPTY_STATE)
  const [isLoadingEarlier, setIsLoadingEarlier] = useState(false)
  const isLoadingEarlierRef = useRef(false)

  useEffect(() => {
    if (!conversationId) {
      return undefined
    }
    let isCancelled = false
    listConversationEvents(conversationId)
      .then((page) => {
        if (!isCancelled) {
          setEventsState((current) => mergeNewestPage(current, conversationId, page))
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setEventsState({ ...EMPTY_STATE, conversationId, errorMessage: error.message })
        }
      })
    return () => {
      isCancelled = true
    }
  }, [conversationId, refreshKey])

  const { nextCursor } = eventsState
  // Rejects when it fails, so the card can say so and the person can try again.
  const loadEarlier = useCallback(async () => {
    if (!nextCursor || isLoadingEarlierRef.current) {
      return
    }
    isLoadingEarlierRef.current = true
    setIsLoadingEarlier(true)
    try {
      const page = await listConversationEvents(conversationId, { cursor: nextCursor })
      // Ignored when another conversation was opened, or the list was replaced, meanwhile.
      setEventsState((current) =>
        current.conversationId === conversationId && current.nextCursor === nextCursor
          ? { ...current, events: [...page.events, ...current.events], nextCursor: page.nextCursor ?? null }
          : current,
      )
    } finally {
      isLoadingEarlierRef.current = false
      setIsLoadingEarlier(false)
    }
  }, [conversationId, nextCursor])

  const isCurrent = eventsState.conversationId === conversationId
  return {
    events: isCurrent ? eventsState.events : [],
    isLoading: Boolean(conversationId) && !isCurrent,
    errorMessage: isCurrent ? eventsState.errorMessage : '',
    hasEarlier: isCurrent && nextCursor !== null,
    isLoadingEarlier,
    loadEarlier,
  }
}
