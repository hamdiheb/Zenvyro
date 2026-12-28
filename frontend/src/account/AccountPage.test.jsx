import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  cancelEmailChange,
  changePassword,
  endOtherSessions,
  endSession,
  getAccount,
  listSessions,
  requestEmailChange,
  updateAccountName,
} from '../api/accountApi.js'
import { ApiRequestError } from '../api/apiClient.js'
import { AccountPage } from './AccountPage.jsx'

// #206: name, email change with re-verification, password change and own sessions.

const USER = { id: 'user-id', name: 'Ada Admin', email: 'ada@shop.test', role: 'admin', emailVerifiedAt: '2027-03-01T10:00:00Z' }
const CURRENT_SESSION = {
  id: 'session-current',
  userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/140.0',
  createdAt: '2027-03-15T09:00:00Z',
  lastSeenAt: '2027-03-15T10:00:00Z',
  isCurrent: true,
}
const PHONE_SESSION = {
  id: 'session-phone',
  userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Version/18.0 Mobile Safari/605.1',
  createdAt: '2027-03-10T09:00:00Z',
  lastSeenAt: '2027-03-14T10:00:00Z',
  isCurrent: false,
}

const updateCurrentUser = vi.fn()
const showToast = vi.fn()

vi.mock('../api/accountApi.js', () => ({
  getAccount: vi.fn(),
  updateAccountName: vi.fn(),
  requestEmailChange: vi.fn(),
  cancelEmailChange: vi.fn(),
  changePassword: vi.fn(),
  listSessions: vi.fn(),
  endSession: vi.fn(),
  endOtherSessions: vi.fn(),
  startTwoStepSetup: vi.fn(),
  confirmTwoStepSetup: vi.fn(),
  renewRecoveryCodes: vi.fn(),
  turnOffTwoStep: vi.fn(),
}))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => ({ currentUser: USER, updateCurrentUser }) }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../hooks/useDocumentTitle.js', () => ({ useDocumentTitle: () => {} }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

function typeInto(label, value) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } })
}

function cardOf(title) {
  return screen.getByRole('heading', { name: title }).closest('section')
}

beforeEach(() => {
  getAccount.mockResolvedValue({ user: USER, pendingEmail: null })
  listSessions.mockResolvedValue({ sessions: [CURRENT_SESSION, PHONE_SESSION] })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('AccountPage', () => {
  it('saves a new name and updates the signed-in user', async () => {
    updateAccountName.mockResolvedValue({ user: { ...USER, name: 'Ada Lovelace' } })
    render(<AccountPage />)

    typeInto('Your name', 'Ada Lovelace')
    fireEvent.click(screen.getByRole('button', { name: 'Save name' }))

    await waitFor(() => expect(updateCurrentUser).toHaveBeenCalledWith({ name: 'Ada Lovelace' }))
    expect(updateAccountName).toHaveBeenCalledWith({ name: 'Ada Lovelace' })
  })

  it('asks for the new email with the current password, then shows it as waiting and lets it be cancelled', async () => {
    requestEmailChange.mockResolvedValue({ pendingEmail: { email: 'ada@new.test' } })
    cancelEmailChange.mockResolvedValue(undefined)
    render(<AccountPage />)
    const emailCard = cardOf('Sign-in email')

    typeInto('New email', 'ada@new.test')
    fireEvent.change(within(emailCard).getByLabelText('Current password'), { target: { value: 'my-password' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))

    expect(await screen.findByText('ada@new.test')).toBeTruthy()
    expect(requestEmailChange).toHaveBeenCalledWith({ email: 'ada@new.test', password: 'my-password' })
    expect(updateCurrentUser).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Cancel change' }))
    await waitFor(() => expect(screen.queryByText(/Waiting for confirmation/)).toBeNull())
  })

  it('shows a wrong password on the email form', async () => {
    requestEmailChange.mockRejectedValue(new ApiRequestError(403, 'The password is not correct.'))
    render(<AccountPage />)
    const emailCard = cardOf('Sign-in email')

    typeInto('New email', 'ada@new.test')
    fireEvent.change(within(emailCard).getByLabelText('Current password'), { target: { value: 'wrong' } })
    fireEvent.click(screen.getByRole('button', { name: 'Change email' }))

    expect(await within(emailCard).findByText('The password is not correct.')).toBeTruthy()
  })

  it('checks the two new passwords match before sending, then reloads the sessions', async () => {
    changePassword.mockResolvedValue({ endedSessionCount: 1 })
    render(<AccountPage />)
    const passwordCard = cardOf('Password')
    await screen.findByText('Safari on iPhone')

    fireEvent.change(within(passwordCard).getByLabelText('Current password'), { target: { value: 'old-password' } })
    typeInto('New password', 'brand-new-password')
    typeInto('Repeat new password', 'brand-new-passw0rd')
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    expect(await screen.findByText('The two new passwords do not match.')).toBeTruthy()
    expect(changePassword).not.toHaveBeenCalled()

    typeInto('Repeat new password', 'brand-new-password')
    fireEvent.click(screen.getByRole('button', { name: 'Change password' }))

    await waitFor(() =>
      expect(changePassword).toHaveBeenCalledWith({ currentPassword: 'old-password', newPassword: 'brand-new-password' }),
    )
    await waitFor(() => expect(listSessions).toHaveBeenCalledTimes(2))
    expect(showToast).toHaveBeenCalledWith({ tone: 'success', message: 'Password changed. Signed out of 1 other session.' })
  })

  it('lists sessions by device, marks this one, and signs out another', async () => {
    endSession.mockResolvedValue(undefined)
    render(<AccountPage />)

    const sessionList = await screen.findByRole('list', { name: 'Signed-in sessions' })
    const rows = within(sessionList).getAllByRole('listitem')
    expect(rows[0].textContent).toContain('Firefox on Linux')
    expect(rows[0].textContent).toContain('This session')
    expect(within(rows[0]).queryByRole('button', { name: 'Sign out' })).toBeNull()

    fireEvent.click(within(rows[1]).getByRole('button', { name: 'Sign out' }))

    await waitFor(() => expect(within(sessionList).getAllByRole('listitem')).toHaveLength(1))
    expect(endSession).toHaveBeenCalledWith('session-phone')
  })

  it('signs out every other session after confirming', async () => {
    endOtherSessions.mockResolvedValue({ endedSessionCount: 1 })
    render(<AccountPage />)
    await screen.findByText('Safari on iPhone')

    fireEvent.click(screen.getByRole('button', { name: 'Sign out all others' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Sign out others' }))

    await waitFor(() => expect(screen.queryByText('Safari on iPhone')).toBeNull())
    expect(endOtherSessions).toHaveBeenCalledTimes(1)
  })
})
