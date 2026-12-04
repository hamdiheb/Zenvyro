import { useEffect, useState } from 'react'
import { listConversationEvents } from '../api/conversationsApi.js'

// The audit trail of one conversation. It loads again when refreshKey changes (the page passes the
// conversation's updatedAt, so every takeover, status change or sent draft shows up).
export function useConversationEvents(conversationId, refreshKey) {
  const [eventsState, setEventsState] = useState({ conversationId: null, events: [], errorMessage: '' })

  useEffect(() => {
    if (!conversationId) {
      return undefined
    }
    let isCancelled = false
    listConversationEvents(conversationId)
      .then((eventsResponse) => {
        if (!isCancelled) {
          setEventsState({ conversationId, events: eventsResponse.events, errorMessage: '' })
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setEventsState({ conversationId, events: [], errorMessage: error.message })
        }
      })
    return () => {
      isCancelled = true
    }
  }, [conversationId, refreshKey])

  const isCurrent = eventsState.conversationId === conversationId
  return {
    events: isCurrent ? eventsState.events : [],
    isLoading: Boolean(conversationId) && !isCurrent,
    errorMessage: isCurrent ? eventsState.errorMessage : '',
  }
}
