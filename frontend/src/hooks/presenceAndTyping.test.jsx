import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { io } from 'socket.io-client'
import { getWidgetSession } from '../api/widgetApi.js'
import { useReplyTyping } from './useReplyTyping.js'
import { useStaffPresence } from './useStaffPresence.js'
import { useWidgetChat } from './useWidgetChat.js'

// #232: who is online, telling the visitor that someone writes, and the visitor's side of it.

vi.mock('socket.io-client', () => ({ io: vi.fn() }))
vi.mock('../api/widgetApi.js', () => ({
  getWidgetSession: vi.fn(),
  listWidgetMessagesAfterSequence: vi.fn(),
  postWidgetMessage: vi.fn(),
  startWidgetSession: vi.fn(),
  rateWidgetConversation: vi.fn(),
}))

const TYPING = 'conversation:typing'

function buildSocket() {
  const listeners = new Map()
  return {
    connected: true,
    active: true,
    emit: vi.fn(),
    connect: vi.fn(),
    disconnect: vi.fn(),
    on: (name, listener) => listeners.set(name, [...(listeners.get(name) ?? []), listener]),
    off: (name, listener) => listeners.set(name, (listeners.get(name) ?? []).filter((other) => other !== listener)),
    receive: (name, payload) => act(() => (listeners.get(name) ?? []).forEach((listener) => listener(payload))),
  }
}
const sentBy = (socket) => socket.emit.mock.calls.map(([name, payload]) => [name, payload.conversationId, payload.isTyping])

let socket
beforeEach(() => {
  socket = buildSocket()
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.clearAllMocks()
  localStorage.clear()
})

describe('useStaffPresence', () => {
  it('follows the list of the server, and knows nobody without a connection', () => {
    const { result } = renderHook(() => useStaffPresence(socket))
    socket.receive('staff:presence', { onlineUserIds: ['ada', 'ben'] })
    expect([...result.current]).toEqual(['ada', 'ben'])
    socket.receive('staff:presence', { onlineUserIds: ['ada'] })
    expect(result.current.has('ben')).toBe(false)
    socket.receive('disconnect', 'transport close')
    expect(result.current.size).toBe(0)
  })
})

describe('useReplyTyping', () => {
  beforeEach(() => vi.useFakeTimers())

  it('repeats now and then while the person types, and ends after a pause', () => {
    const { result } = renderHook(() => useReplyTyping(socket, 'chat-1'))
    for (const text of ['H', 'He', 'Hel']) {
      result.current(text)
      vi.advanceTimersByTime(1000)
    }
    expect(sentBy(socket)).toEqual([[TYPING, 'chat-1', true]])
    result.current('Hell')
    expect(sentBy(socket)).toHaveLength(2)
    vi.advanceTimersByTime(4000)
    expect(sentBy(socket).at(-1)).toEqual([TYPING, 'chat-1', false])
    vi.advanceTimersByTime(10_000)
    expect(sentBy(socket)).toHaveLength(3)
  })

  it('ends when the text is gone, sent or left for another conversation, and never sends the text', () => {
    const { result, rerender } = renderHook(({ id }) => useReplyTyping(socket, id), { initialProps: { id: 'chat-1' } })
    result.current('')
    expect(socket.emit).not.toHaveBeenCalled()
    result.current('Secret words')
    result.current('')
    result.current('More')
    rerender({ id: 'chat-2' })
    expect(sentBy(socket)).toEqual([
      [TYPING, 'chat-1', true], [TYPING, 'chat-1', false], [TYPING, 'chat-1', true], [TYPING, 'chat-1', false],
    ])
    expect(JSON.stringify(socket.emit.mock.calls)).not.toContain('Secret')
  })

  it('says nothing without a connection', () => {
    socket.connected = false
    const { result } = renderHook(() => useReplyTyping(socket, 'chat-1'))
    result.current('Hello')
    expect(socket.emit).not.toHaveBeenCalled()
  })
})

describe('the visitor', () => {
  it('sees that someone writes until the reply arrives, the server says so, or nothing comes for a while', async () => {
    const widgetKey = `wk_${'0'.repeat(32)}`
    localStorage.setItem(`zenvyro.widgetSession.${widgetKey}`, 'token')
    getWidgetSession.mockResolvedValue({ messages: [], conversation: null, business: { name: 'Shop' } })
    io.mockReturnValue(socket)
    const { result } = renderHook(() => useWidgetChat(widgetKey))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    const typing = (isTyping) => socket.receive('conversation:agent_typing', { conversationId: 'chat-1', isTyping })

    typing(true)
    expect(result.current.isTyping).toBe(true)
    typing(false)
    expect(result.current.isTyping).toBe(false)

    typing(true)
    const createdAt = '2027-03-15T10:00:00Z'
    socket.receive('message:created', { message: { id: 'm1', senderType: 'customer', body: 'Hi', createdAt } })
    expect(result.current.isTyping).toBe(true)
    socket.receive('message:created', { message: { id: 'm2', senderType: 'agent', body: 'Hello', createdAt } })
    expect(result.current.isTyping).toBe(false)

    vi.useFakeTimers()
    typing(true)
    act(() => vi.advanceTimersByTime(12_000))
    expect(result.current.isTyping).toBe(false)
  })
})
