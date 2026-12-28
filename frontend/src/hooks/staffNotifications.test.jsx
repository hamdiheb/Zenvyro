import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NotificationsCard } from '../account/NotificationsCard.jsx'
import { getNotificationSettings, updateNotificationSettings } from '../api/accountApi.js'
import { getUnreadCounts, markConversationRead } from '../api/conversationsApi.js'
import { useMarkConversationRead } from './useMarkConversationRead.js'
import { StaffNotificationsProvider, useStaffNotifications } from './useStaffNotifications.jsx'
import { ToastProvider } from './useToast.jsx'

// Live notices, unread counts and notification settings (#224).

const socket = vi.hoisted(() => {
  const listeners = new Map()
  return {
    on: (name, listener) => listeners.set(name, [...(listeners.get(name) ?? []), listener]),
    off: (name, listener) => listeners.set(name, (listeners.get(name) ?? []).filter((other) => other !== listener)),
    receive: (name, payload) => (listeners.get(name) ?? []).forEach((listener) => listener(payload)),
  }
})
vi.mock('./useRealtimeSocket.js', async (importOriginal) => ({ ...(await importOriginal()), useRealtimeSocket: () => socket }))
vi.mock('../api/accountApi.js', () => ({ getNotificationSettings: vi.fn(), updateNotificationSettings: vi.fn() }))
vi.mock('../api/conversationsApi.js', () => ({ getUnreadCounts: vi.fn(), markConversationRead: vi.fn() }))

const ALL_ON = { newConversations: true, needsPerson: true, assignments: true, escalationEmails: true }
let visibility
let deviceNotifications

function Thread({ conversationId, messages }) {
  useMarkConversationRead(conversationId, messages)
  const { unreadCounts } = useStaffNotifications()
  return <p>unread: {JSON.stringify(unreadCounts)}</p>
}
const Address = () => <p>at {useLocation().pathname}</p>

async function open(path, children = null) {
  const page = (content) => (
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <StaffNotificationsProvider>
          <Address />
          {content}
        </StaffNotificationsProvider>
      </ToastProvider>
    </MemoryRouter>
  )
  const { rerender } = render(page(children))
  await act(() => new Promise((resolve) => setTimeout(resolve, 5)))
  return (nextChildren) => act(async () => rerender(page(nextChildren)))
}
const receive = (name, payload) => act(async () => socket.receive(name, payload))
const notice = (kind, conversationId = 'chat-1') =>
  receive('notification:created', { kind, conversationId, customerName: 'Riley' })
const setVisibility = (state) =>
  act(async () => {
    visibility = state
    document.dispatchEvent(new Event('visibilitychange'))
  })

beforeEach(() => {
  visibility = 'visible'
  vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => visibility)
  deviceNotifications = []
  class FakeNotification {
    static permission = 'default'
    static requestPermission = vi.fn(async () => (FakeNotification.permission = 'granted'))
    constructor(title, options) {
      Object.assign(this, { title, ...options, close: vi.fn() })
      deviceNotifications.push(this)
    }
  }
  vi.stubGlobal('Notification', FakeNotification)
  localStorage.clear()
  getNotificationSettings.mockResolvedValue({ notifications: ALL_ON })
  getUnreadCounts.mockResolvedValue({ unreadCounts: {} })
  markConversationRead.mockResolvedValue(undefined)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('live notices', () => {
  it('shows a message that opens the conversation', async () => {
    await open('/dashboard')
    await notice('needs_person')
    expect(screen.getByText('Riley needs a person.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Open' }))
    expect(screen.getByText('at /agent/conversations/chat-1')).toBeTruthy()
    expect(screen.queryByText('Riley needs a person.')).toBeNull()
  })

  it('stays quiet about the conversation on screen, and about a kind that is switched off', async () => {
    getNotificationSettings.mockResolvedValue({ notifications: { ...ALL_ON, assignments: false } })
    await open('/agent/conversations/chat-1')
    await notice('needs_person')
    await notice('assigned', 'chat-2')
    expect(screen.queryByRole('status')).toBeNull()
    await notice('conversation_started', 'chat-2')
    expect(screen.getByText('New conversation from Riley.')).toBeTruthy()
  })

  it('uses the computer only in the background, once switched on, and without the name', async () => {
    await open('/dashboard', <NotificationsCard />)
    await setVisibility('hidden')
    await notice('needs_person')
    expect(deviceNotifications).toEqual([])

    await act(async () => fireEvent.click(screen.getByRole('switch', { name: 'Notifications on this device' })))
    expect(deviceNotifications.map(({ title }) => title)).toEqual(['Notifications are on.'])
    await notice('needs_person')
    expect(deviceNotifications[1]).toMatchObject({ title: 'A customer needs a person.', tag: 'chat-1:needs_person' })
    expect(JSON.stringify(deviceNotifications)).not.toContain('Riley')
    await act(async () => deviceNotifications[1].onclick())
    expect(screen.getByText('at /agent/conversations/chat-1')).toBeTruthy()

    await setVisibility('visible')
    await notice('needs_person', 'chat-2')
    expect(deviceNotifications).toHaveLength(2)
  })

  it('says so when the browser blocks or cannot show them', async () => {
    Notification.permission = 'denied'
    await open('/account', <NotificationsCard />)
    expect(screen.getByRole('switch', { name: 'Notifications on this device' }).disabled).toBe(true)
    expect(screen.getByText(/Blocked in this browser/)).toBeTruthy()
  })
})

describe('unread counts', () => {
  it('marks the open conversation as read once it is really seen, and only once per message', async () => {
    getUnreadCounts.mockResolvedValue({ unreadCounts: { 'chat-1': 2, 'chat-2': 1 } })
    visibility = 'hidden'
    const thread = (count) => (
      <Thread conversationId="chat-1" messages={Array.from({ length: count }, (_item, index) => ({ sequenceNumber: index + 1 }))} />
    )
    const rerender = await open('/agent/conversations/chat-1', thread(2))
    expect(markConversationRead).not.toHaveBeenCalled()

    await setVisibility('visible')
    expect(markConversationRead.mock.calls).toEqual([['chat-1', 2]])
    expect(screen.getByText('unread: {"chat-2":1}')).toBeTruthy()

    // The count is still old: no second request until there is a newer message.
    await receive('conversation:read', { conversationId: 'chat-1' })
    expect(markConversationRead).toHaveBeenCalledTimes(1)
    await rerender(thread(3))
    expect(markConversationRead).toHaveBeenLastCalledWith('chat-1', 3)
  })
})

describe('notification settings', () => {
  it('saves one setting, and keeps the old value when that fails', async () => {
    updateNotificationSettings.mockResolvedValueOnce({ notifications: { ...ALL_ON, escalationEmails: false } })
    await open('/account', <NotificationsCard />)
    const emailSwitch = screen.getByRole('switch', { name: 'Email when nobody answers' })
    fireEvent.click(emailSwitch)
    await waitFor(() => expect(emailSwitch.getAttribute('aria-checked')).toBe('false'))
    expect(updateNotificationSettings).toHaveBeenCalledWith({ escalationEmails: false })

    updateNotificationSettings.mockRejectedValueOnce(new Error('Not saved.'))
    fireEvent.click(emailSwitch)
    expect(await screen.findByText('Not saved.')).toBeTruthy()
    expect(emailSwitch.getAttribute('aria-checked')).toBe('false')
  })
})
