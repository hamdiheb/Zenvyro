import { useCallback, useEffect, useState } from 'react'
import { listConversations } from '../api/conversationsApi.js'
import { CONVERSATION_CREATED_EVENT, CONVERSATION_UPDATED_EVENT } from './realtimeEventNames.js'
import { useRealtimeEventListener, useRealtimeSocket } from './useRealtimeSocket.js'

const MAXIMUM_PAGE_SIZE = 50

// How many conversations are escalated now, for the red badge on the sidebar's Escalated item.
// There is no count endpoint, so it counts one page (capped at 50, shown as "50+") and loads again on
// every conversation:created / conversation:updated event.
export function useEscalatedCount() {
  const [escalatedCount, setEscalatedCount] = useState(0)
  const realtimeSocket = useRealtimeSocket()

  const loadCount = useCallback(async () => {
    try {
      const escalatedPage = await listConversations({ view: 'all', status: 'escalated', limit: MAXIMUM_PAGE_SIZE })
      setEscalatedCount(escalatedPage.conversations.length)
    } catch {
      // The badge is a hint; a failed load just keeps the last count.
    }
  }, [])

  useEffect(() => {
    const firstLoadId = setTimeout(loadCount, 0)
    return () => clearTimeout(firstLoadId)
  }, [loadCount])

  useRealtimeEventListener(realtimeSocket, CONVERSATION_UPDATED_EVENT, loadCount)
  useRealtimeEventListener(realtimeSocket, CONVERSATION_CREATED_EVENT, loadCount)

  return { escalatedCount, isCountCapped: escalatedCount >= MAXIMUM_PAGE_SIZE }
}
