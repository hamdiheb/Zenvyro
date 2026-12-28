import { useCallback, useEffect, useState } from 'react'
import { countConversations, listConversations } from '../api/conversationsApi.js'
import { useConversationChanges } from './useConversationChanges.js'

const ESCALATED_LIST_SIZE = 5

// The exact number of conversations per status, the average customer rating (#216), and the newest escalated ones: a customer is waiting there.
// Both load again when a conversation changes. A part that never loaded stays null and is shown as "-".
export function useConversationCounts() {
  const [countsState, setCountsState] = useState({ isLoading: true, counts: null, rating: null, escalatedConversations: null })

  const loadCounts = useCallback(async () => {
    const [countResponse, escalatedConversations] = await Promise.all([
      countConversations().catch(() => null),
      listConversations({ view: 'all', status: 'escalated', limit: ESCALATED_LIST_SIZE }).then(
        (response) => response.conversations,
        () => null,
      ),
    ])
    setCountsState((current) => ({
      isLoading: false,
      counts: countResponse?.counts ?? current.counts,
      rating: countResponse?.rating ?? current.rating,
      escalatedConversations: escalatedConversations ?? current.escalatedConversations,
    }))
  }, [])

  useEffect(() => {
    const firstLoadId = setTimeout(loadCounts, 0)
    return () => clearTimeout(firstLoadId)
  }, [loadCounts])

  useConversationChanges(loadCounts)

  return countsState
}
