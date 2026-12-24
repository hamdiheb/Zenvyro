import { StrictMode } from 'react'
import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { verifyEmail } from '../api/authenticationApi.js'
import { VerifyEmailPage } from './VerifyEmailPage.jsx'

// #205: opening the emailed link confirms the address once, signed in or not.

const setEmailVerifiedAt = vi.fn()

vi.mock('../api/authenticationApi.js', () => ({ verifyEmail: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({
  useCurrentUser: () => ({ currentUser: null, setEmailVerifiedAt }),
}))

function renderAt(hash) {
  window.location.hash = hash
  return render(
    <StrictMode>
      <MemoryRouter>
        <VerifyEmailPage />
      </MemoryRouter>
    </StrictMode>,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  window.location.hash = ''
})

describe('VerifyEmailPage', () => {
  it('confirms the token from the link once, even when React runs effects twice', async () => {
    verifyEmail.mockResolvedValue({ emailVerifiedAt: '2027-03-15T10:00:00Z' })

    renderAt('#token=first-token')

    expect(await screen.findByText('Email confirmed')).toBeTruthy()
    expect(verifyEmail).toHaveBeenCalledTimes(1)
    expect(verifyEmail).toHaveBeenCalledWith({ token: 'first-token' })
    expect(setEmailVerifiedAt).toHaveBeenCalledWith('2027-03-15T10:00:00Z')
    expect(screen.getByRole('link', { name: 'Sign in' })).toBeTruthy()
  })

  it('explains an expired or used link', async () => {
    verifyEmail.mockRejectedValue(new Error('This confirmation link is invalid, already used or expired.'))

    renderAt('#token=used-token')

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Links work once, for 24 hours')
  })

  it('needs no request when the link has no token', () => {
    renderAt('')

    expect(screen.getByRole('alert')).toBeTruthy()
    expect(verifyEmail).not.toHaveBeenCalled()
  })
})
