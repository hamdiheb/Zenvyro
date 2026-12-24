import { StrictMode } from 'react'
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmEmailChange } from '../api/accountApi.js'
import { ApiRequestError } from '../api/apiClient.js'
import { ConfirmEmailChangePage } from './ConfirmEmailChangePage.jsx'

// #206: opening the link sent to the new address makes it the sign-in email, once, signed in or not.

const session = { currentUser: null, updateCurrentUser: vi.fn() }

vi.mock('../api/accountApi.js', () => ({ confirmEmailChange: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))

function renderAt(hash) {
  window.location.hash = hash
  return render(
    <StrictMode>
      <MemoryRouter>
        <ConfirmEmailChangePage />
      </MemoryRouter>
    </StrictMode>,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  session.currentUser = null
  window.location.hash = ''
})

describe('ConfirmEmailChangePage', () => {
  it('confirms the token once and updates the signed-in user', async () => {
    session.currentUser = { id: 'user-id', email: 'old@shop.test' }
    confirmEmailChange.mockResolvedValue({ email: 'new@shop.test' })

    renderAt('#token=change-token')

    expect(await screen.findByText('Email changed')).toBeTruthy()
    expect(confirmEmailChange).toHaveBeenCalledTimes(1)
    expect(confirmEmailChange).toHaveBeenCalledWith({ token: 'change-token' })
    // The page updates the user in an effect, which can run just after the text appears.
    await waitFor(() => expect(session.updateCurrentUser).toHaveBeenCalledWith({ email: 'new@shop.test' }))
    expect(screen.getByRole('link', { name: 'Go to account settings' })).toBeTruthy()
  })

  it('explains a used or expired link', async () => {
    confirmEmailChange.mockRejectedValue(new ApiRequestError(400, 'This confirmation link is invalid.'))

    renderAt('#token=used-token')

    expect((await screen.findByRole('alert')).textContent).toContain('Links work once, for 24 hours')
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy()
  })

  it('says when the address was taken meanwhile', async () => {
    confirmEmailChange.mockRejectedValue(new ApiRequestError(409, 'This email address is already used by another account.'))

    renderAt('#token=late-token')

    expect((await screen.findByRole('alert')).textContent).toBe('This email address is already used by another account.')
  })

  it('needs no request when the link has no token', () => {
    renderAt('')

    expect(screen.getByRole('alert')).toBeTruthy()
    expect(confirmEmailChange).not.toHaveBeenCalled()
  })
})
