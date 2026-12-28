import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { signUpBusinessOwner } from '../api/authenticationApi.js'
import { SessionProvider } from '../hooks/useCurrentUser.jsx'
import { SignUpPage } from './SignUpPage.jsx'

vi.mock('../api/authenticationApi.js', () => ({
  acceptStaffInvitation: vi.fn(),
  fetchCurrentUser: vi.fn(),
  signInStaffUser: vi.fn(),
  signOutStaffUser: vi.fn(),
  signUpBusinessOwner: vi.fn(),
}))

afterEach(() => {
  cleanup()
  localStorage.clear()
  vi.clearAllMocks()
})

function submitSignUp() {
  render(
    <MemoryRouter initialEntries={['/sign-up']}>
      <SessionProvider>
        <Routes>
          <Route path="/sign-up" element={<SignUpPage />} />
          <Route path="/dashboard" element={<p>The dashboard</p>} />
        </Routes>
      </SessionProvider>
    </MemoryRouter>,
  )
  const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })
  fill('Business name', 'Acme Shoes')
  fill('Your name', 'Ada Owner')
  fill('Work email', 'ada@example.test')
  fill('Password', 'correct-horse-battery')
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }))
}

describe('sign-up page (#153)', () => {
  it('asks the person to check their email, and signs nobody in', async () => {
    signUpBusinessOwner.mockResolvedValue({ message: 'Check your email to finish creating your account.' })
    submitSignUp()

    expect((await screen.findByRole('status')).textContent).toContain('ada@example.test')
    expect(screen.getByRole('link', { name: 'Go to sign in' }).getAttribute('href')).toBe('/sign-in')
    expect(localStorage.getItem('zenvyro.hasSignedIn')).toBeNull()
  })

  it('opens the dashboard when the API signed the owner in', async () => {
    signUpBusinessOwner.mockResolvedValue({ user: { id: 'u1', name: 'Ada', role: 'owner' }, business: { id: 'b1', name: 'Acme Shoes' } })
    submitSignUp()

    expect(await screen.findByText('The dashboard')).toBeTruthy()
  })
})
