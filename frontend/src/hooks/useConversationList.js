import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { listConversations } from '../api/conversationsApi.js'
import { isAbortError } from '../api/apiClient.js'
import { applyConversation, removeConversation } from './conversationListUpdates.js'

const CONVERSATION_PAGE_SIZE = 25

const EMPTY_LIST_STATE = { listKey: null, conversations: [], nextCursor: null, errorMessage: '' }

// Loads the first pageCount pages of a list.
async function loadPages({ filters, pageCount }) {
  let conversations = []
  let nextCursor
  for (let pageNumber = 1; pageNumber === 1 || (nextCursor && pageNumber <= pageCount); pageNumber += 1) {
    const page = await listConversations({ ...filters, cursor: nextCursor, limit: CONVERSATION_PAGE_SIZE })
    conversations = [...conversations, ...page.conversations]
    nextCursor = page.nextCursor
  }
  return { conversations, nextCursor }
}

// Loads the inbox list, with cursor pagination. givenFilters: view (mine | unassigned | all) and, optionally, status,
// search, labelId, assignedAgentId, teamId, activeFrom and activeTo (#223). The list is "loading" until a response for the current
// filters arrives.
// Live events keep it up to date (#193): the page passes them to storeConversation and dropConversation, and calls
// refresh when the connection comes back. There is no polling.
// A "Load more" page is applied only to the list it was asked for (#192): changing a filter aborts the
// request, and a late answer for the old filters is dropped.
export function useConversationList(givenFilters, currentUserId) {
  const listKey = JSON.stringify(givenFilters)
  // The same object until a filter changes, whatever object the caller builds on each render.
  const filters = useMemo(() => JSON.parse(listKey), [listKey])
  const [listState, setListState] = useState(EMPTY_LIST_STATE)
  // The list key whose next page is loading, or null.
  const [loadingMoreListKey, setLoadingMoreListKey] = useState(null)
  const isLoadingMore = loadingMoreListKey !== null && loadingMoreListKey === listKey
  const latestListKeyReference = useRef(listKey)
  const loadedCountReference = useRef(0)
  const moreRequestReference = useRef(null)
  // One array per request that is under way, with the live changes since it started. The answer can be older than
  // those changes, so they are applied to it again.
  const changesDuringRequestsReference = useRef(new Set())

  useEffect(() => {
    latestListKeyReference.current = listKey
    loadedCountReference.current = listState.listKey === listKey ? listState.conversations.length : 0
  })

  // New filters cancel the old list's "Load more" request.
  useEffect(() => {
    return () => {
      moreRequestReference.current?.abort()
      moreRequestReference.current = null
    }
  }, [listKey])

  // Runs a list request and returns its answer with applyChanges(conversations, hasMore).
  const requestWithLiveChanges = useCallback(async (request) => {
    const changes = []
    changesDuringRequestsReference.current.add(changes)
    try {
      const conversationPage = await request()
      return {
        ...conversationPage,
        applyChanges: (conversations, hasMore) =>
          changes.reduce((changedConversations, change) => change(changedConversations, hasMore), conversations),
      }
    } finally {
      changesDuringRequestsReference.current.delete(changes)
    }
  }, [])

  const refresh = useCallback(async () => {
    const requestedListKey = listKey
    // As many pages as the person already loaded, so a refresh does not shorten the list.
    const pageCount = Math.ceil(loadedCountReference.current / CONVERSATION_PAGE_SIZE)
    try {
      const { conversations, nextCursor, applyChanges } = await requestWithLiveChanges(() =>
        loadPages({ filters, pageCount }),
      )
      if (requestedListKey !== latestListKeyReference.current) {
        return
      }
      setListState({
        listKey: requestedListKey,
        conversations: applyChanges(conversations, Boolean(nextCursor)),
        nextCursor,
        errorMessage: '',
      })
    } catch (error) {
      if (requestedListKey === latestListKeyReference.current) {
        setListState((currentState) => ({
          ...(currentState.listKey === requestedListKey ? currentState : EMPTY_LIST_STATE),
          listKey: requestedListKey,
          errorMessage: error.message,
        }))
      }
    }
  }, [listKey, filters, requestWithLiveChanges])

  useEffect(() => {
    const firstFetchId = setTimeout(refresh, 0)
    return () => clearTimeout(firstFetchId)
  }, [refresh])

  const isCurrentList = listState.listKey === listKey
  const nextCursor = isCurrentList ? listState.nextCursor : null

  const loadMore = useCallback(async () => {
    if (!nextCursor || isLoadingMore) {
      return
    }
    const requestedListKey = listKey
    const abortController = new AbortController()
    moreRequestReference.current = abortController
    setLoadingMoreListKey(requestedListKey)
    try {
      const conversationPage = await requestWithLiveChanges(() =>
        listConversations({
          ...filters,
          cursor: nextCursor,
          limit: CONVERSATION_PAGE_SIZE,
          signal: abortController.signal,
        }),
      )
      setListState((currentState) => {
        if (currentState.listKey !== requestedListKey || latestListKeyReference.current !== requestedListKey) {
          return currentState
        }
        const knownIds = new Set(currentState.conversations.map((conversation) => conversation.id))
        const newConversations = conversationPage.conversations.filter((conversation) => !knownIds.has(conversation.id))
        return {
          ...currentState,
          conversations: conversationPage.applyChanges(
            [...currentState.conversations, ...newConversations],
            Boolean(conversationPage.nextCursor),
          ),
          nextCursor: conversationPage.nextCursor,
        }
      })
    } catch (error) {
      if (!isAbortError(error)) {
        setListState((currentState) =>
          currentState.listKey === requestedListKey ? { ...currentState, errorMessage: error.message } : currentState,
        )
      }
    } finally {
      if (moreRequestReference.current === abortController) {
        moreRequestReference.current = null
      }
      setLoadingMoreListKey((loadingKey) => (loadingKey === requestedListKey ? null : loadingKey))
    }
  }, [listKey, filters, nextCursor, isLoadingMore, requestWithLiveChanges])

  const changeList = useCallback(
    (change) => {
      changesDuringRequestsReference.current.forEach((changes) => changes.push(change))
      setListState((currentState) =>
        currentState.listKey === listKey
          ? { ...currentState, conversations: change(currentState.conversations, Boolean(currentState.nextCursor)) }
          : currentState,
      )
    },
    [listKey],
  )

  // A new or changed conversation: it is added, moved, replaced or, when it no longer fits the filters, removed.
  const storeConversation = useCallback(
    (conversation) =>
      changeList((conversations, hasMore) =>
        applyConversation(conversations, conversation, { ...filters, currentUserId }, hasMore),
      ),
    [changeList, filters, currentUserId],
  )

  const dropConversation = useCallback(
    (conversationId) => changeList((conversations) => removeConversation(conversations, conversationId)),
    [changeList],
  )

  return {
    conversations: isCurrentList ? listState.conversations : [],
    isLoading: !isCurrentList,
    isLoadingMore,
    hasMore: Boolean(nextCursor),
    errorMessage: isCurrentList ? listState.errorMessage : '',
    loadMore,
    refresh,
    storeConversation,
    dropConversation,
  }
}
