import { act, cleanup, renderHook, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { io } from 'socket.io-client'
import { getWidgetSession, postWidgetMessage, startWidgetSession } from '../api/widgetApi.js'
import { readHostIdentity } from '../utils/widgetIdentity.js'
import { useWidgetChat } from './useWidgetChat.js'

// The signed-in customer of the host website (#217): the chat starts by itself, and never carries over to another customer.

vi.mock('socket.io-client', () => ({ io: vi.fn() }))
vi.mock('../api/widgetApi.js', () => ({
  getWidgetSession: vi.fn(),
  listWidgetMessagesAfterSequence: vi.fn(),
  postWidgetMessage: vi.fn(),
  startWidgetSession: vi.fn(),
  rateWidgetConversation: vi.fn(),
}))

const WIDGET_KEY = `wk_${'0'.repeat(32)}`
const STORAGE_KEY = `zenvyro.widgetSession.${WIDGET_KEY}`
const HASH = 'a'.repeat(64)
const ANA = { userId: 'cust-1', userHash: HASH, name: 'Ana', email: 'ana@example.test' }

beforeEach(() => {
  localStorage.clear()
  io.mockReturnValue({ on: vi.fn(), off: vi.fn(), disconnect: vi.fn(), connect: vi.fn(), active: true, connected: true, emit: vi.fn() })
  getWidgetSession.mockResolvedValue({ messages: [], conversation: null, business: { name: 'Shop' } })
  startWidgetSession.mockResolvedValue({ sessionToken: 'token-new', business: { name: 'Shop' }, isIdentityVerified: true })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('what the host page may pass', () => {
  it.each([
    ['nothing', undefined, null],
    ['no id', { userHash: HASH }, null],
    ['no signature', { userId: 'u' }, null],
    ['a signature that is not hex', { userId: 'u', userHash: 'z'.repeat(64) }, null],
    ['a number', 5, null],
    ['a right one, with the signature in lower case and the texts trimmed', { userId: ' u ', userHash: HASH.toUpperCase(), name: ' Ana ', email: 7 }, { userId: 'u', userHash: HASH, name: 'Ana', email: '' }],
  ])('reads %s', (_name, value, expected) => {
    expect(readHostIdentity(value)).toEqual(expected)
  })
})

describe('the chat of a signed-in customer', () => {
  it('starts by itself, with the id, the signature and the name and email the website sent, and shows no form', async () => {
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY, ANA))
    expect(result.current.phase).toBe('loading')
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    expect(startWidgetSession).toHaveBeenCalledTimes(1)
    expect(startWidgetSession).toHaveBeenCalledWith({ widgetKey: WIDGET_KEY, name: 'Ana', email: 'ana@example.test', userId: 'cust-1', userHash: HASH })
    expect(localStorage.getItem(STORAGE_KEY)).toBe('token-new')
  })

  it('waits while the page has not said who is signed in', () => {
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY, null, { isIdentityPending: true }))
    expect(result.current.phase).toBe('loading')
    expect(startWidgetSession).not.toHaveBeenCalled()
  })

  it('resumes the chat that was started for the same customer, and starts none', async () => {
    localStorage.setItem(STORAGE_KEY, 'token-ana')
    localStorage.setItem(`${STORAGE_KEY}.user`, 'cust-1')
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY, ANA))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    expect(getWidgetSession).toHaveBeenCalledWith('token-ana')
    expect(startWidgetSession).not.toHaveBeenCalled()
  })

  it("does not show another customer's chat, and starts a new one", async () => {
    localStorage.setItem(STORAGE_KEY, 'token-bo')
    localStorage.setItem(`${STORAGE_KEY}.user`, 'cust-2')
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY, ANA))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    expect(getWidgetSession).not.toHaveBeenCalledWith('token-bo')
    expect(startWidgetSession).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(`${STORAGE_KEY}.user`)).toBe('cust-1')
  })

  it('does not show a signed-in customer\'s chat to a visitor nobody signed, and the other way round', async () => {
    localStorage.setItem(STORAGE_KEY, 'token-ana')
    localStorage.setItem(`${STORAGE_KEY}.user`, 'cust-1')
    const anonymous = renderHook(() => useWidgetChat(WIDGET_KEY, null))
    expect(anonymous.result.current.phase).toBe('pre-chat')
    anonymous.unmount()
    localStorage.setItem(STORAGE_KEY, 'token-visitor')
    localStorage.removeItem(`${STORAGE_KEY}.user`)
    const signed = renderHook(() => useWidgetChat(WIDGET_KEY, ANA))
    await waitFor(() => expect(signed.result.current.phase).toBe('ready'))
    expect(getWidgetSession).not.toHaveBeenCalledWith('token-visitor')
  })

  it('still resumes a plain visitor\'s chat when nobody is signed in (the way it was)', async () => {
    localStorage.setItem(STORAGE_KEY, 'token-visitor')
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY, null))
    expect(result.current.phase).toBe('loading')
    await waitFor(() => expect(result.current.phase).toBe('ready'))
    expect(startWidgetSession).not.toHaveBeenCalled()
  })

  it('shows the form with the error when the automatic start fails, and tries again with the same identity when asked', async () => {
    startWidgetSession.mockRejectedValueOnce(new Error('The chat could not be started.'))
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY, ANA))
    await waitFor(() => expect(result.current.phase).toBe('pre-chat'))
    expect(result.current.errorMessage).toBe('The chat could not be started.')
    expect(startWidgetSession).toHaveBeenCalledTimes(1)
    await act(async () => {
      await result.current.startChat({ name: 'Typed name' })
    })
    expect(startWidgetSession).toHaveBeenLastCalledWith(expect.objectContaining({ name: 'Typed name', userId: 'cust-1', userHash: HASH }))
    await waitFor(() => expect(result.current.phase).toBe('ready'))
  })
})

describe('a blocked customer (#166)', () => {
  const blockedError = Object.assign(new Error('This chat is not available.'), { statusCode: 403 })

  it('sees a closed chat, keeps the session and opens no socket', async () => {
    localStorage.setItem(STORAGE_KEY, 'token-visitor')
    getWidgetSession.mockRejectedValue(blockedError)
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY, null))

    await waitFor(() => expect(result.current.phase).toBe('blocked'))
    expect(localStorage.getItem(STORAGE_KEY)).toBe('token-visitor')
    expect(io).not.toHaveBeenCalled()
  })

  it('has the open chat closed when the next message is refused', async () => {
    localStorage.setItem(STORAGE_KEY, 'token-visitor')
    postWidgetMessage.mockRejectedValue(blockedError)
    const { result } = renderHook(() => useWidgetChat(WIDGET_KEY, null))
    await waitFor(() => expect(result.current.phase).toBe('ready'))

    await act(async () => {
      await result.current.sendMessage('Hello')
    })
    expect(result.current.phase).toBe('blocked')
  })
})
