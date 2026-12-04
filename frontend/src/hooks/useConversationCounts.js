import { useEffect, useState } from 'react'
import { listConversations } from '../api/conversationsApi.js'

const MAXIMUM_PAGE_SIZE = 50
const COUNTED_STATUSES = ['open', 'pending', 'escalated']

// How many conversations are open, pending and escalated now. There is no count endpoint, so each count is
// one page (capped at 50, flagged as capped). A status whose request failed stays null and is shown as "-".
export function useConversationCounts() {
  const [countsState, setCountsState] = useState({ isLoading: true, counts: {} })

  useEffect(() => {
    let isCancelled = false
    Promise.all(
      COUNTED_STATUSES.map((status) =>
        listConversations({ view: 'all', status, limit: MAXIMUM_PAGE_SIZE }).then(
          (page) => ({ count: page.conversations.length, isCapped: page.conversations.length >= MAXIMUM_PAGE_SIZE }),
          () => null,
        ),
      ),
    ).then((results) => {
      if (!isCancelled) {
        setCountsState({ isLoading: false, counts: Object.fromEntries(COUNTED_STATUSES.map((status, index) => [status, results[index]])) })
      }
    })
    return () => {
      isCancelled = true
    }
  }, [])

  return countsState
}
