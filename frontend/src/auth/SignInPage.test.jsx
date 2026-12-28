import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '../api/apiClient.js'
import { SignInPage } from './SignInPage.jsx'

const signIn = vi.fn()
const finishSignIn = vi.fn()
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => ({ currentUser: null, signIn, finishSignIn }) }))

async function submitPassword() {
  fireEvent.change(screen.getByLabelText('Email'), { target: { value: 'ada@shop.test' } })
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'my-password' } })
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
}

function renderPage() {
  render(
    <MemoryRouter initialEntries={['/sign-in']}>
      <Routes>
        <Route path="/sign-in" element={<SignInPage />} />
        <Route path="/dashboard" element={<p>Dashboard</p>} />
      </Routes>
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('SignInPage', () => {
  it('opens the dashboard after the password when no code is needed', async () => {
    signIn.mockResolvedValue('')
    renderPage()
    await submitPassword()
    expect(await screen.findByText('Dashboard')).toBeTruthy()
  })

  it('asks for the code, keeps the person there after a wrong one, then opens the dashboard (#162)', async () => {
    signIn.mockResolvedValue('challenge')
    finishSignIn.mockRejectedValueOnce(new ApiRequestError(400, 'The code is not correct.')).mockResolvedValueOnce({})
    renderPage()
    await submitPassword()

    fireEvent.change(await screen.findByLabelText('Code from your authenticator app'), { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('The code is not correct.')).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'Use a recovery code' }))
    fireEvent.change(screen.getByLabelText('Recovery code'), { target: { value: ' aaaa-bbbb-cccc-dddd ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('Dashboard')).toBeTruthy()
    expect(finishSignIn).toHaveBeenLastCalledWith({ challengeToken: 'challenge', code: 'aaaa-bbbb-cccc-dddd' })
  })

  it('goes back to an empty password when the step took too long', async () => {
    signIn.mockResolvedValue('challenge')
    finishSignIn.mockRejectedValue(new ApiRequestError(401, 'This took too long. Please sign in again.'))
    renderPage()
    await submitPassword()
    fireEvent.change(await screen.findByLabelText('Code from your authenticator app'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }))
    expect(await screen.findByText('This took too long. Please sign in again.')).toBeTruthy()
    expect(screen.getByLabelText('Password').value).toBe('')
    expect(screen.getByLabelText('Email').value).toBe('ada@shop.test')
  })
})
