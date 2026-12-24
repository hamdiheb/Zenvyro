import { useCallback, useEffect, useState } from 'react'
import { listConversations } from '../api/conversationsApi.js'
import { CONVERSATION_CREATED_EVENT, CONVERSATION_UPDATED_EVENT } from './realtimeEventNames.js'
import { useRealtimeEventListener, useRealtimeSocket } from './useRealtimeSocket.js'

const MAXIMUM_PAGE_SIZE = 50
const COUNTED_STATUSES = ['open', 'pending', 'escalated']

function loadStatusPage(status) {
  return listConversations({ view: 'all', status, limit: MAXIMUM_PAGE_SIZE }).then(
    ({ conversations }) => ({ conversations, count: conversations.length, isCapped: conversations.length >= MAXIMUM_PAGE_SIZE }),
    () => null,
  )
}

// How many conversations are open, pending and escalated now, and the conversations themselves. There is no count
// endpoint, so each count is one page (capped at 50, flagged as capped). A status whose request failed stays null
// and is shown as "-". The escalated ones load again on every conversation event: a customer is waiting there.
export function useConversationCounts() {
  const [countsState, setCountsState] = useState({ isLoading: true, counts: {} })
  const realtimeSocket = useRealtimeSocket()

  useEffect(() => {
    let isCancelled = false
    Promise.all(COUNTED_STATUSES.map(loadStatusPage)).then((results) => {
      if (!isCancelled) {
        setCountsState({ isLoading: false, counts: Object.fromEntries(COUNTED_STATUSES.map((status, index) => [status, results[index]])) })
      }
    })
    return () => {
      isCancelled = true
    }
  }, [])

  const reloadEscalated = useCallback(async () => {
    const escalated = await loadStatusPage('escalated')
    if (escalated) {
      setCountsState((current) => ({ ...current, counts: { ...current.counts, escalated } }))
    }
  }, [])

  useRealtimeEventListener(realtimeSocket, CONVERSATION_UPDATED_EVENT, reloadEscalated)
  useRealtimeEventListener(realtimeSocket, CONVERSATION_CREATED_EVENT, reloadEscalated)

  return countsState
}
