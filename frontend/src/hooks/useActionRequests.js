import { useCallback, useEffect, useRef, useState } from 'react'
import { isAbortError } from '../api/apiClient.js'
import { listActionRequests } from '../api/actionRequestsApi.js'
import { ACTION_REQUEST_CHANGED_EVENT } from './realtimeEventNames.js'
import { useRealtimeEventListener, useRealtimeSocket } from './useRealtimeSocket.js'

const PAGE_SIZE = 25

const newestFirst = (first, second) => Date.parse(second.createdAt) - Date.parse(first.createdAt)

// Puts a new or changed request in the list, or takes it out when it no longer fits the filters.
export function applyActionRequest(actionRequests, changed, { status, conversationId }) {
  const others = actionRequests.filter(({ id }) => id !== changed.id)
  const isListed = (!status || changed.status === status) && (!conversationId || changed.conversationId === conversationId)
  return isListed ? [...others, changed].sort(newestFirst) : others
}

// The action requests of one state or one conversation (#236), page by page. Live changes and the answer of the person's
// own step (storeActionRequest) go straight into the list. The caller mounts it again (key) for other filters.
/** @param {{ status?: string, conversationId?: string }} filters */
export function useActionRequests({ status, conversationId }) {
  const [state, setState] = useState({ actionRequests: [], nextCursor: null, isLoading: true, errorMessage: '' })
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const [loadCount, setLoadCount] = useState(0)
  const abortReference = useRef(new AbortController())
  const realtimeSocket = useRealtimeSocket()

  useEffect(() => {
    const abortController = new AbortController()
    abortReference.current = abortController
    listActionRequests({ status, conversationId, limit: PAGE_SIZE, signal: abortController.signal })
      .then((page) => setState({ actionRequests: page.actionRequests, nextCursor: page.nextCursor, isLoading: false, errorMessage: '' }))
      .catch((error) => {
        if (!isAbortError(error)) {
          setState((current) => ({ ...current, isLoading: false, errorMessage: error.message }))
        }
      })
    return () => abortController.abort()
  }, [status, conversationId, loadCount])

  const storeActionRequest = useCallback(
    (changed) =>
      setState((current) => ({ ...current, actionRequests: applyActionRequest(current.actionRequests, changed, { status, conversationId }) })),
    [status, conversationId],
  )
  useRealtimeEventListener(realtimeSocket, ACTION_REQUEST_CHANGED_EVENT, ({ actionRequest }) => storeActionRequest(actionRequest))
  // After a lost connection some changes were missed.
  useRealtimeEventListener(realtimeSocket, 'connect', () => setLoadCount((count) => count + 1))

  const loadMore = async () => {
    const { signal } = abortReference.current
    setIsLoadingMore(true)
    try {
      const page = await listActionRequests({ status, conversationId, cursor: state.nextCursor, limit: PAGE_SIZE, signal })
      setState((current) => {
        const knownIds = new Set(current.actionRequests.map(({ id }) => id))
        return {
          ...current,
          actionRequests: [...current.actionRequests, ...page.actionRequests.filter(({ id }) => !knownIds.has(id))],
          nextCursor: page.nextCursor,
        }
      })
    } catch (error) {
      if (!isAbortError(error)) {
        setState((current) => ({ ...current, errorMessage: error.message }))
      }
    } finally {
      setIsLoadingMore(false)
    }
  }

  return { ...state, hasMore: Boolean(state.nextCursor), isLoadingMore, loadMore, storeActionRequest }
}
