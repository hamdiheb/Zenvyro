import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { io } from 'socket.io-client'
import { getWidgetSession, listWidgetMessagesAfterSequence, rateWidgetConversation } from '../../../api/widgetApi.js'
import { useWidgetChat } from '../../../hooks/useWidgetChat.js'
import { ChatRatingPrompt } from './ChatRatingPrompt.jsx'

vi.mock('socket.io-client', () => ({ io: vi.fn() }))
vi.mock('../../../api/widgetApi.js', () => ({
  getWidgetSession: vi.fn(),
  listWidgetMessagesAfterSequence: vi.fn(),
  postWidgetMessage: vi.fn(),
  rateWidgetConversation: vi.fn(),
  startWidgetSession: vi.fn(),
}))

const WIDGET_KEY = `wk_${'0'.repeat(32)}`

afterEach(() => {
  vi.clearAllMocks()
  cleanup()
  localStorage.clear()
})

describe('asking for a rating (#216)', () => {
  it('sends the chosen stars with the comment, and only after "Send rating"', () => {
    const onRate = vi.fn().mockResolvedValue(true)
    render(<ChatRatingPrompt onRate={onRate} />)
    expect(screen.queryByRole('button', { name: 'Send rating' })).toBeNull()
    fireEvent.click(screen.getByRole('radio', { name: '4 stars' }))
    fireEvent.change(screen.getByLabelText(/Anything to add/), { target: { value: ' Thanks ' } })
    expect(onRate).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Send rating' }))
    expect(onRate).toHaveBeenCalledWith({ score: 4, comment: 'Thanks' })
  })

  it('can be sent again after it failed', async () => {
    const onRate = vi.fn().mockResolvedValue(false)
    render(<ChatRatingPrompt onRate={onRate} />)
    fireEvent.click(screen.getByRole('radio', { name: '1 star' }))
    const sendButton = screen.getByRole('button', { name: 'Send rating' })
    fireEvent.click(sendButton)
    await waitFor(() => expect(sendButton.disabled).toBe(false))
  })
})

describe('when the chat asks', () => {
  let listeners

  beforeEach(() => {
    listeners = {}
    io.mockReturnValue({
      connected: true,
      active: true,
      on: (name, listener) => { listeners[name] = [...(listeners[name] ?? []), listener] },
      off: () => {},
      connect: () => {},
      disconnect: () => {},
    })
    listWidgetMessagesAfterSequence.mockResolvedValue({ messages: [], nextAfterSequence: null })
    getWidgetSession.mockResolvedValue({ business: { name: 'Shop' }, conversation: { status: 'open', isRated: false }, messages: [] })
    localStorage.setItem(`zenvyro.widgetSession.${WIDGET_KEY}`, 'token')
  })

  const receive = (name, payload) => act(async () => listeners[name].forEach((listener) => listener(payload)))

  it('learns live that the conversation is resolved, rated and reopened', async () => {
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    expect(result.current.isResolved).toBe(false)

    await receive('conversation:state', { status: 'resolved', isRated: false })
    expect(result.current).toMatchObject({ isResolved: true, isRated: false })

    rateWidgetConversation.mockResolvedValue({ conversation: { status: 'resolved', isRated: true } })
    await act(() => result.current.rateChat({ score: 5, comment: '' }))
    expect(result.current).toMatchObject({ isResolved: true, isRated: true })

    await receive('conversation:state', { status: 'open', isRated: false })
    expect(result.current.isResolved).toBe(false)
  })

  it('asks after a reconnect too, when the conversation was resolved meanwhile', async () => {
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    await receive('connect')
    expect(getWidgetSession).toHaveBeenCalledTimes(1)
    getWidgetSession.mockResolvedValue({ business: { name: 'Shop' }, conversation: { status: 'resolved', isRated: false }, messages: [] })
    await receive('disconnect', 'transport close')
    await receive('connect')
    await waitFor(() => expect(result.current.isResolved).toBe(true))
  })
})
