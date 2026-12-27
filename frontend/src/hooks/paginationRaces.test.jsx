import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { listConversationMessages, listConversations } from '../api/conversationsApi.js'
import { useConversationMessages } from './useConversationMessages.js'
import { useConversationList } from './useConversationList.js'

// #192: a page that answers after the agent moved on must not land in what is on screen now.

vi.mock('../api/conversationsApi.js', () => ({
  listConversationMessages: vi.fn(),
  listConversations: vi.fn(),
}))

// A promise the test resolves by hand, so it controls which answer arrives when. Rejects with an AbortError
// when the request's signal aborts, like fetch does.
function deferredResponse(signal) {
  let resolveResponse
  const promise = new Promise((resolve, reject) => {
    resolveResponse = resolve
    signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')))
  })
  return { promise, resolveResponse }
}

function message(id, conversationId) {
  return { id, conversationId, body: `${id} body`, createdAt: '2027-03-15T10:00:00Z' }
}

afterEach(() => {
  vi.clearAllMocks()
})

describe('useConversationMessages', () => {
  it('drops an older page of conversation A that answers after the agent opened conversation B', async () => {
    const pendingOlderPages = []
    listConversationMessages.mockImplementation((conversationId, { cursor, signal }) => {
      if (cursor) {
        const pending = deferredResponse(signal)
        pendingOlderPages.push({ conversationId, ...pending })
        return pending.promise
      }
      return Promise.resolve({
        messages: [message(`${conversationId}-newest`, conversationId)],
        nextCursor: `${conversationId}-cursor`,
      })
    })

    const { result, rerender } = renderHook(({ conversationId }) => useConversationMessages(conversationId), {
      initialProps: { conversationId: 'conversation-a' },
    })
    await waitFor(() => expect(result.current.hasOlder).toBe(true))

    let olderLoad
    act(() => {
      olderLoad = result.current.loadOlder()
    })
    expect(result.current.isLoadingOlder).toBe(true)

    rerender({ conversationId: 'conversation-b' })
    await waitFor(() => expect(result.current.messages.map((item) => item.id)).toEqual(['conversation-b-newest']))
    expect(result.current.isLoadingOlder).toBe(false)

    // The old request was cancelled; even if its answer still arrives, it must not land in B.
    await act(async () => {
      pendingOlderPages[0].resolveResponse({ messages: [message('a-old', 'conversation-a')], nextCursor: null })
      await olderLoad
    })

    expect(result.current.messages.map((item) => item.id)).toEqual(['conversation-b-newest'])
    expect(result.current.hasOlder).toBe(true)
    expect(result.current.errorMessage).toBe('')
  })

  it('still adds an older page when the agent stays on the conversation', async () => {
    listConversationMessages.mockImplementation((conversationId, { cursor }) =>
      Promise.resolve(
        cursor
          ? { messages: [message('a-old', conversationId)], nextCursor: null }
          : { messages: [message('a-newest', conversationId)], nextCursor: 'a-cursor' },
      ),
    )
    const { result } = renderHook(() => useConversationMessages('conversation-a'))
    await waitFor(() => expect(result.current.hasOlder).toBe(true))

    await act(async () => {
      await result.current.loadOlder()
    })

    expect(result.current.messages.map((item) => item.id).sort()).toEqual(['a-newest', 'a-old'])
    expect(result.current.hasOlder).toBe(false)
  })
})

describe('useConversationList', () => {
  function conversation(id) {
    return { id, customerName: id }
  }

  it('drops a "Load more" page of the old filters that answers after the filters changed', async () => {
    const pendingMorePages = []
    listConversations.mockImplementation(({ view, status, cursor, signal }) => {
      if (cursor) {
        const pending = deferredResponse(signal)
        pendingMorePages.push(pending)
        return pending.promise
      }
      const prefix = `${view}-${status || 'any'}`
      return Promise.resolve({ conversations: [conversation(`${prefix}-1`)], nextCursor: `${prefix}-cursor` })
    })

    const { result, rerender } = renderHook(({ status }) => useConversationList({ view: 'all', status }), {
      initialProps: { status: '' },
    })
    await waitFor(() => expect(result.current.hasMore).toBe(true))

    let moreLoad
    act(() => {
      moreLoad = result.current.loadMore()
    })
    expect(result.current.isLoadingMore).toBe(true)

    rerender({ status: 'escalated' })
    await waitFor(() => expect(result.current.conversations.map((item) => item.id)).toEqual(['all-escalated-1']))
    expect(result.current.isLoadingMore).toBe(false)

    await act(async () => {
      pendingMorePages[0].resolveResponse({ conversations: [conversation('all-any-2')], nextCursor: null })
      await moreLoad
    })

    expect(result.current.conversations.map((item) => item.id)).toEqual(['all-escalated-1'])
    expect(result.current.hasMore).toBe(true)
  })

  it('still appends the next page when the filters stay the same', async () => {
    listConversations.mockImplementation(({ cursor }) =>
      Promise.resolve(
        cursor
          ? { conversations: [conversation('second')], nextCursor: null }
          : { conversations: [conversation('first')], nextCursor: 'cursor' },
      ),
    )
    const { result } = renderHook(() => useConversationList({ view: 'all', status: '' }))
    await waitFor(() => expect(result.current.hasMore).toBe(true))

    await act(async () => {
      await result.current.loadMore()
    })

    expect(result.current.conversations.map((item) => item.id)).toEqual(['first', 'second'])
    expect(result.current.hasMore).toBe(false)
  })
})
