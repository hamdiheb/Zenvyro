import { act, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { io } from 'socket.io-client'
import { listConversationMessages, listConversations, listMessagesAfterSequence } from '../api/conversationsApi.js'
import { getWidgetSession, listWidgetMessagesAfterSequence } from '../api/widgetApi.js'
import { useConversationList } from './useConversationList.js'
import { useConversationMessages } from './useConversationMessages.js'
import { useConversationRoom } from './useRealtimeSocket.js'
import { RECONNECTING_NOTICE_DELAY_MILLISECONDS, useIsReconnecting } from './useIsReconnecting.js'
import { useWidgetChat } from './useWidgetChat.js'

// #193: messages and conversations that change while the connection is away appear after the reconnect, and the
// inbox does not poll.

vi.mock('socket.io-client', () => ({ io: vi.fn() }))
vi.mock('../api/conversationsApi.js', () => ({
  listConversationMessages: vi.fn(),
  listConversations: vi.fn(),
  listMessagesAfterSequence: vi.fn(),
}))
vi.mock('../api/widgetApi.js', () => ({
  getWidgetSession: vi.fn(),
  listWidgetMessagesAfterSequence: vi.fn(),
  postWidgetMessage: vi.fn(),
  startWidgetSession: vi.fn(),
}))

const WIDGET_KEY = `wk_${'0'.repeat(32)}`
const STORAGE_KEY = `zenvyro.widgetSession.${WIDGET_KEY}`

function message(sequenceNumber, conversationId = 'conversation-a') {
  return {
    id: `${conversationId}-${sequenceNumber}`,
    conversationId,
    sequenceNumber,
    senderType: 'ai',
    body: `Message ${sequenceNumber}`,
    createdAt: new Date(Date.UTC(2027, 2, 15, 10, 0, sequenceNumber)).toISOString(),
  }
}

function conversation(id, minute, changes = {}) {
  const time = new Date(Date.UTC(2027, 2, 15, 10, minute)).toISOString()
  return { id, status: 'open', assignedAgentId: null, lastMessageAt: time, updatedAt: time, ...changes }
}

function createFakeSocket({ connected = true } = {}) {
  const listeners = {}
  const socket = {
    connected,
    active: true,
    connect: vi.fn(),
    disconnect: vi.fn(),
    emit: vi.fn((_eventName, payload, acknowledge) => acknowledge?.({ isSuccessful: true, ...payload })),
    on: (eventName, listener) => { listeners[eventName] = [...(listeners[eventName] ?? []), listener] },
    off: (eventName, listener) => { listeners[eventName] = (listeners[eventName] ?? []).filter((item) => item !== listener) },
    receive: (eventName, value) => {
      if (eventName === 'connect') socket.connected = true
      if (eventName === 'disconnect') socket.connected = false
      listeners[eventName]?.forEach((listener) => listener(value))
    },
  }
  return socket
}

const sequencesOf = (messages) => messages.map((item) => item.sequenceNumber)
const idsOf = (conversations) => conversations.map((item) => item.id)

beforeEach(() => {
  localStorage.clear()
})

afterEach(() => {
  vi.useRealTimers()
  vi.resetAllMocks()
})

describe('the open conversation', () => {
  function useOpenConversation(socket, conversationId) {
    const history = useConversationMessages(conversationId)
    useConversationRoom(socket, conversationId, history.catchUp)
    return history
  }

  it('loads every page of missed messages after a reconnect, also when a newer live message came first', async () => {
    const socket = createFakeSocket()
    listConversationMessages.mockResolvedValue({ messages: [message(4), message(5)], nextCursor: null })
    listMessagesAfterSequence.mockResolvedValue({ messages: [], nextAfterSequence: null })
    const { result } = renderHook(() => useOpenConversation(socket, 'conversation-a'))
    await waitFor(() => expect(listMessagesAfterSequence).toHaveBeenCalledWith('conversation-a', 5))

    socket.receive('disconnect', 'transport close')
    listMessagesAfterSequence.mockImplementation((_conversationId, afterSequence) =>
      Promise.resolve(
        afterSequence === 5
          ? { messages: [message(6)], nextAfterSequence: 6 }
          : { messages: [message(7), message(8)], nextAfterSequence: null },
      ),
    )
    await act(async () => {
      result.current.appendMessage(message(8))
    })
    await act(async () => socket.receive('connect'))

    await waitFor(() => expect(sequencesOf(result.current.messages)).toEqual([4, 5, 6, 7, 8]))
  })

  it('tries again while the server is still starting', async () => {
    vi.useFakeTimers()
    const socket = createFakeSocket()
    listConversationMessages.mockResolvedValue({ messages: [message(1)], nextCursor: null })
    listMessagesAfterSequence
      .mockRejectedValueOnce(Object.assign(new Error('Bad gateway'), { statusCode: 502 }))
      .mockResolvedValue({ messages: [message(2)], nextAfterSequence: null })
    const { result } = renderHook(() => useOpenConversation(socket, 'conversation-a'))
    await act(async () => vi.advanceTimersByTimeAsync(0))
    expect(sequencesOf(result.current.messages)).toEqual([1])
    await act(async () => vi.advanceTimersByTimeAsync(1_000))

    expect(sequencesOf(result.current.messages)).toEqual([1, 2])
  })

  it('never puts missed messages of one conversation in another', async () => {
    const socket = createFakeSocket()
    let answerForA
    listConversationMessages.mockImplementation((conversationId) =>
      Promise.resolve({ messages: [message(1, conversationId)], nextCursor: null }),
    )
    listMessagesAfterSequence.mockImplementation((conversationId) =>
      conversationId === 'conversation-a'
        ? new Promise((resolve) => { answerForA = resolve })
        : Promise.resolve({ messages: [], nextAfterSequence: null }),
    )
    const { result, rerender } = renderHook(({ id }) => useOpenConversation(socket, id), { initialProps: { id: 'conversation-a' } })
    await waitFor(() => expect(answerForA).toBeTypeOf('function'))
    rerender({ id: 'conversation-b' })
    await waitFor(() => expect(result.current.messages).toHaveLength(1))
    await act(async () => answerForA({ messages: [message(2, 'conversation-a')], nextAfterSequence: null }))

    expect(result.current.messages.map((item) => item.id)).toEqual(['conversation-b-1'])
  })

  it('loads the newest page again when the first load had failed', async () => {
    const socket = createFakeSocket()
    listConversationMessages.mockRejectedValueOnce(new Error('Offline')).mockResolvedValue({ messages: [message(9)], nextCursor: 'older' })
    const { result } = renderHook(() => useOpenConversation(socket, 'conversation-a'))

    await waitFor(() => expect(sequencesOf(result.current.messages)).toEqual([9]))
    expect(result.current.errorMessage).toBe('')
    expect(result.current.hasOlder).toBe(true)
    expect(listMessagesAfterSequence).not.toHaveBeenCalled()
  })
})

describe('the inbox list', () => {
  async function renderList({ view = 'all', status = '', page }) {
    listConversations.mockResolvedValue(page)
    const rendered = renderHook(() => useConversationList({ view, status }, 'me'))
    await waitFor(() => expect(rendered.result.current.isLoading).toBe(false))
    return rendered
  }

  it('adds, moves and removes conversations from live events, and never polls', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true })
    const { result } = await renderList({
      status: 'open',
      page: { conversations: [conversation('b', 2), conversation('a', 1)], nextCursor: null },
    })

    act(() => result.current.storeConversation(conversation('new', 3)))
    expect(idsOf(result.current.conversations)).toEqual(['new', 'b', 'a'])
    act(() => result.current.storeConversation(conversation('a', 4)))
    expect(idsOf(result.current.conversations)).toEqual(['a', 'new', 'b'])
    // An older event that arrives late changes nothing.
    act(() => result.current.storeConversation(conversation('a', 1, { status: 'resolved' })))
    expect(idsOf(result.current.conversations)).toEqual(['a', 'new', 'b'])
    act(() => result.current.storeConversation(conversation('new', 5, { status: 'resolved' })))
    expect(idsOf(result.current.conversations)).toEqual(['a', 'b'])
    act(() => result.current.dropConversation('b'))
    expect(idsOf(result.current.conversations)).toEqual(['a'])

    await act(async () => vi.advanceTimersByTimeAsync(120_000))
    expect(listConversations).toHaveBeenCalledTimes(1)
  })

  it('keeps to the "Assigned to me" and "Unassigned" views', async () => {
    const page = { conversations: [], nextCursor: null }
    const mine = await renderList({ view: 'mine', page })
    act(() => {
      mine.result.current.storeConversation(conversation('a', 1, { assignedAgentId: 'me' }))
      mine.result.current.storeConversation(conversation('b', 2, { assignedAgentId: 'someone-else' }))
      mine.result.current.storeConversation(conversation('c', 3))
    })
    expect(idsOf(mine.result.current.conversations)).toEqual(['a'])

    const unassigned = await renderList({ view: 'unassigned', page })
    act(() => {
      unassigned.result.current.storeConversation(conversation('a', 1, { assignedAgentId: 'me' }))
      unassigned.result.current.storeConversation(conversation('c', 3))
    })
    expect(idsOf(unassigned.result.current.conversations)).toEqual(['c'])
  })

  it('leaves a conversation older than the loaded pages to "Load more"', async () => {
    const { result } = await renderList({ page: { conversations: [conversation('b', 5)], nextCursor: 'more' } })
    act(() => result.current.storeConversation(conversation('old', 1)))
    expect(idsOf(result.current.conversations)).toEqual(['b'])
  })

  it('keeps live changes that arrive while a refresh is loading', async () => {
    const { result } = await renderList({ page: { conversations: [conversation('b', 2), conversation('a', 1)], nextCursor: null } })
    let answerRefresh
    listConversations.mockImplementation(() => new Promise((resolve) => { answerRefresh = resolve }))
    let refresh
    act(() => { refresh = result.current.refresh() })
    act(() => {
      result.current.storeConversation(conversation('new', 3))
      result.current.dropConversation('a')
    })
    await act(async () => {
      answerRefresh({ conversations: [conversation('b', 2), conversation('a', 1)], nextCursor: null })
      await refresh
    })
    expect(idsOf(result.current.conversations)).toEqual(['new', 'b'])
  })
})

describe('the reconnecting notice', () => {
  it('appears after a moment without a connection and goes away on reconnect', async () => {
    vi.useFakeTimers()
    const socket = createFakeSocket()
    const { result } = renderHook(() => useIsReconnecting(socket))
    act(() => socket.receive('disconnect', 'transport close'))
    act(() => vi.advanceTimersByTime(RECONNECTING_NOTICE_DELAY_MILLISECONDS - 1))
    expect(result.current).toBe(false)
    act(() => vi.advanceTimersByTime(1))
    expect(result.current).toBe(true)
    act(() => socket.receive('connect'))
    expect(result.current).toBe(false)
  })
})

describe('the visitor chat', () => {
  async function renderChat() {
    const socket = createFakeSocket({ connected: false })
    io.mockReturnValue(socket)
    localStorage.setItem(STORAGE_KEY, 'visitor-token')
    getWidgetSession.mockResolvedValue({ business: { name: 'Shop' }, conversation: {}, messages: [message(1)] })
    listWidgetMessagesAfterSequence.mockResolvedValue({ messages: [], nextAfterSequence: null })
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    await act(async () => socket.receive('connect'))
    return { socket, result }
  }

  it('shows the replies the visitor missed after a deploy closed the socket', async () => {
    const { socket, result } = await renderChat()
    listWidgetMessagesAfterSequence.mockResolvedValue({ messages: [message(2), message(3)], nextAfterSequence: null })

    await act(async () => socket.receive('disconnect', 'io server disconnect'))
    expect(socket.connect).toHaveBeenCalledTimes(1)
    await act(async () => socket.receive('connect'))

    expect(listWidgetMessagesAfterSequence).toHaveBeenLastCalledWith('visitor-token', 1)
    expect(sequencesOf(result.current.messages)).toEqual([1, 2, 3])
  })

  it('ends the chat when the server refuses the socket because the session is over', async () => {
    const { socket, result } = await renderChat()
    listWidgetMessagesAfterSequence.mockRejectedValue(Object.assign(new Error('Ended'), { statusCode: 401 }))
    socket.active = false
    await act(async () => socket.receive('connect_error', new Error('Ended')))

    expect(result.current.phase).toBe('pre-chat')
    expect(localStorage.getItem(STORAGE_KEY)).toBeNull()
  })
})
