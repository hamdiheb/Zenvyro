import { useCallback, useEffect, useRef, useState } from 'react'
import { isAbortError } from '../api/apiClient.js'
import { listCustomers } from '../api/customersApi.js'

const PAGE_SIZE = 25
const SEARCH_DEBOUNCE_MILLISECONDS = 300
// The server refuses shorter searches.
const SEARCH_MINIMUM_LENGTH = 2

// The customer list for a search text, page by page (#231). A new search cancels the requests of the old one.
export function useCustomers(searchText) {
  const trimmedText = searchText.trim()
  const search = trimmedText.length >= SEARCH_MINIMUM_LENGTH ? trimmedText : ''
  const [state, setState] = useState({ customers: [], nextCursor: null, isLoading: true, errorMessage: '' })
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const requestReference = useRef(new AbortController())

  useEffect(() => {
    const abortController = new AbortController()
    requestReference.current = abortController
    const searchTimer = setTimeout(async () => {
      try {
        const page = await listCustomers({ search, limit: PAGE_SIZE, signal: abortController.signal })
        setState({ customers: page.customers, nextCursor: page.nextCursor, isLoading: false, errorMessage: '' })
      } catch (error) {
        if (!isAbortError(error)) {
          setState({ customers: [], nextCursor: null, isLoading: false, errorMessage: error.message })
        }
      }
    }, search ? SEARCH_DEBOUNCE_MILLISECONDS : 0)
    return () => {
      clearTimeout(searchTimer)
      abortController.abort()
    }
  }, [search])

  const loadMore = useCallback(async () => {
    const { signal } = requestReference.current
    setIsLoadingMore(true)
    try {
      const page = await listCustomers({ search, cursor: state.nextCursor, limit: PAGE_SIZE, signal })
      if (!signal.aborted) {
        setState((current) => ({ ...current, customers: [...current.customers, ...page.customers], nextCursor: page.nextCursor, errorMessage: '' }))
      }
    } catch (error) {
      if (!isAbortError(error)) {
        setState((current) => ({ ...current, errorMessage: error.message }))
      }
    } finally {
      setIsLoadingMore(false)
    }
  }, [search, state.nextCursor])

  return { ...state, hasMore: Boolean(state.nextCursor), isSearching: Boolean(search), isLoadingMore, loadMore }
}
