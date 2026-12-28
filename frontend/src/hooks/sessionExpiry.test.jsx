import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { io } from 'socket.io-client'
import { requestJson } from '../api/apiClient.js'
import { ProtectedRoute } from '../auth/ProtectedRoute.jsx'
import { AppShell } from '../components/layout/AppShell'
import { StaffPage } from '../components/layout/StaffPage'
import { SessionProvider, useCurrentUser } from './useCurrentUser.jsx'
import { ToastProvider } from './useToast.jsx'
import { disconnectStaffSocket, SOCKET_RETRY_DELAY_MILLISECONDS, useRealtimeSocket } from './useRealtimeSocket.js'

// #161: a session that ends by itself sends the person to sign-in once, and the socket stops retrying.

vi.mock('socket.io-client', () => ({ io: vi.fn() }))
vi.mock('../components/layout/Sidebar', () => ({
  Sidebar: ({ onSignOut }) => <button onClick={onSignOut}>Sign out</button>,
}))

const SESSION = {
  user: { id: 'user-id', name: 'Ada Admin', email: 'ada@shop.test', role: 'admin', emailVerifiedAt: '2027-03-01T10:00:00Z' },
  business: { id: 'business-id', name: 'Shop', deletionDueAt: null },
}

let responses
let staffSocket
let visitedSignIns

function respondWith(status, body) {
  return new Response(status === 204 ? null : JSON.stringify(body ?? { error: 'Your session has ended. Please sign in again.' }), {
    status,
  })
}

function createFakeSocket() {
  const listeners = {}
  return {
    active: true,
    connect: vi.fn(),
    disconnect: vi.fn(),
    emit: vi.fn(),
    on: (eventName, listener) => {
      listeners[eventName] = [...(listeners[eventName] ?? []), listener]
    },
    off: () => {},
    receive: (eventName, value) => listeners[eventName]?.forEach((listener) => listener(value)),
  }
}

function SignInProbe() {
  const location = useLocation()
  const { signIn } = useCurrentUser()
  visitedSignIns.push(location.key)
  return (
    <div>
      <p>Sign-in page</p>
      <p data-testid="state">{JSON.stringify(location.state)}</p>
      <button onClick={() => signIn({ email: 'ada@shop.test', password: 'password' })}>Sign in</button>
    </div>
  )
}

const requestFailed = vi.fn()

function InboxPage() {
  useRealtimeSocket()
  const load = (path) => requestJson(path).catch(requestFailed)
  return (
    <AppShell>
      <StaffPage title="Inbox">
        <p>Staff page</p>
        <button onClick={() => ['/api/labels', '/api/users', '/api/conversations'].forEach(load)}>Load</button>
        <button onClick={() => load('/api/slow')}>Load slowly</button>
      </StaffPage>
    </AppShell>
  )
}

async function renderStaffPage() {
  render(
    <MemoryRouter initialEntries={['/agent?view=mine']}>
      <ToastProvider>
        <SessionProvider>
          <Routes>
            <Route path="/agent" element={<ProtectedRoute><InboxPage /></ProtectedRoute>} />
            <Route path="/sign-in" element={<SignInProbe />} />
          </Routes>
        </SessionProvider>
      </ToastProvider>
    </MemoryRouter>,
  )
  await screen.findByText('Staff page')
}

beforeEach(() => {
  visitedSignIns = []
  requestFailed.mockReset()
  staffSocket = createFakeSocket()
  io.mockReset().mockReturnValue(staffSocket)
  responses = { '/api/authentication/me': () => respondWith(200, SESSION) }
  vi.stubGlobal('fetch', vi.fn(async (path) => (responses[path] ?? (() => respondWith(401)))()))
})

afterEach(() => {
  cleanup()
  disconnectStaffSocket()
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('session expiry (#161)', () => {
  it('goes to sign-in once, with the return path and a notice, when several requests answer 401', async () => {
    await renderStaffPage()
    fireEvent.click(screen.getByText('Load'))

    await screen.findByText('Sign-in page')
    expect(JSON.parse(screen.getByTestId('state').textContent)).toEqual({
      returnPath: '/agent?view=mine',
      notice: 'Your session has ended. Please sign in again.',
    })
    expect(new Set(visitedSignIns).size).toBe(1)
    expect(requestFailed).not.toHaveBeenCalled()
    expect(staffSocket.disconnect).toHaveBeenCalled()
  })

  it('keeps the person signed in when a request fails for another reason', async () => {
    responses['/api/labels'] = () => respondWith(403, { error: 'Not allowed.' })
    responses['/api/users'] = () => respondWith(500, { error: 'Broken.' })
    responses['/api/conversations'] = () => respondWith(200, {})
    await renderStaffPage()
    fireEvent.click(screen.getByText('Load'))

    await waitFor(() => expect(requestFailed).toHaveBeenCalledTimes(2))
    expect(screen.getByText('Staff page')).toBeTruthy()
  })

  it('ignores a late 401 from the previous session after signing in again', async () => {
    let answerSlowRequest
    responses['/api/slow'] = () => new Promise((resolve) => { answerSlowRequest = () => resolve(respondWith(401)) })
    responses['/api/authentication/sign-in'] = () => respondWith(200, SESSION)
    await renderStaffPage()
    fireEvent.click(screen.getByText('Load slowly'))
    fireEvent.click(screen.getByText('Load'))
    fireEvent.click(await screen.findByText('Sign in'))
    await waitFor(() => expect(screen.queryByText('Sign in')).toBeTruthy())

    // The probe does not navigate by itself; what matters is that the new session survives.
    await act(async () => answerSlowRequest())
    responses['/api/labels'] = () => respondWith(200, {})
    await expect(requestJson('/api/labels')).resolves.toEqual({})
    expect(new Set(visitedSignIns).size).toBe(1)
  })
})

describe('staff socket (#161)', () => {
  it('ends the session and does not reconnect when the server refuses the socket', async () => {
    await renderStaffPage()
    vi.useFakeTimers()
    responses['/api/authentication/me'] = () => respondWith(401)
    staffSocket.active = false
    await act(async () => staffSocket.receive('connect_error', new Error('Your session has ended.')))
    await act(async () => vi.advanceTimersByTimeAsync(SOCKET_RETRY_DELAY_MILLISECONDS * 3))

    expect(screen.getByText('Sign-in page')).toBeTruthy()
    expect(staffSocket.connect).not.toHaveBeenCalled()
  })

  it('tries again later when the socket was refused but the session is fine', async () => {
    await renderStaffPage()
    vi.useFakeTimers()
    staffSocket.active = false
    await act(async () => staffSocket.receive('connect_error', new Error('Could not verify your session.')))
    expect(staffSocket.connect).not.toHaveBeenCalled()
    await act(async () => vi.advanceTimersByTimeAsync(SOCKET_RETRY_DELAY_MILLISECONDS))

    expect(staffSocket.connect).toHaveBeenCalledTimes(1)
    expect(screen.getByText('Staff page')).toBeTruthy()
  })

  it('leaves network problems to Socket.IO, and reconnects once after the server closes the socket', async () => {
    await renderStaffPage()
    fetch.mockClear()
    await act(async () => staffSocket.receive('connect_error', new Error('xhr poll error')))
    await act(async () => staffSocket.receive('disconnect', 'transport close'))
    expect(fetch).not.toHaveBeenCalled()
    expect(staffSocket.connect).not.toHaveBeenCalled()

    await act(async () => staffSocket.receive('disconnect', 'io server disconnect'))
    expect(staffSocket.connect).toHaveBeenCalledTimes(1)
  })
})

describe('signing out (#161)', () => {
  it('stays signed in and says so when the request fails, then works on a second try', async () => {
    responses['/api/authentication/sign-out'] = () => Promise.reject(new TypeError('offline'))
    await renderStaffPage()
    fireEvent.click(screen.getByText('Sign out'))
    await screen.findByText(/You are still signed in/)
    expect(screen.getByText('Staff page')).toBeTruthy()

    responses['/api/authentication/sign-out'] = () => respondWith(204)
    fireEvent.click(screen.getByText('Sign out'))
    await screen.findByText('Sign-in page')
    expect(screen.getByTestId('state').textContent).not.toContain('session has ended')
  })
})
