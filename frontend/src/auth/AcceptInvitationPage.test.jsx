import { cleanup, render, screen } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { previewStaffInvitation } from '../api/authenticationApi.js'
import { ApiRequestError } from '../api/apiClient.js'
import { AcceptInvitationPage } from './AcceptInvitationPage.jsx'

// #207: the invitation page says which workspace invites the person before they accept.

vi.mock('../api/authenticationApi.js', () => ({ previewStaffInvitation: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({
  useCurrentUser: () => ({ currentUser: null, acceptInvitation: vi.fn() }),
}))
vi.mock('../hooks/useDocumentTitle.js', () => ({ useDocumentTitle: () => {} }))
vi.mock('../components/sections/AuthCardSection', () => ({
  AuthCardSection: ({ title, description, children }) => (
    <div>
      <h1>{title}</h1>
      <p>{description}</p>
      {children}
    </div>
  ),
}))

function renderAt(hash) {
  window.location.hash = hash
  return render(
    <MemoryRouter>
      <AcceptInvitationPage />
    </MemoryRouter>,
  )
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
  window.location.hash = ''
})

describe('AcceptInvitationPage', () => {
  it('shows the workspace, inviter, email and role from the invitation', async () => {
    previewStaffInvitation.mockResolvedValue({
      invitation: { businessName: 'Corner Bakery', email: 'sam@example.test', role: 'agent', inviterName: 'Olivia' },
    })

    renderAt('#token=good-token')

    expect(await screen.findByRole('heading', { name: 'Join Corner Bakery on Zenvyro' })).toBeTruthy()
    expect(screen.getByText(/Olivia invited sam@example.test to join as an agent\./)).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Join the team' })).toBeTruthy()
    expect(previewStaffInvitation).toHaveBeenCalledWith({ token: 'good-token' })
  })

  it('says the link is not valid any more, before asking for a name and password', async () => {
    previewStaffInvitation.mockRejectedValue(new ApiRequestError(400, 'This invitation link is invalid, already used or expired.'))

    renderAt('#token=used-token')

    expect((await screen.findByRole('alert')).textContent).toContain('This invitation link is not valid any more.')
    expect(screen.queryByRole('button', { name: 'Join the team' })).toBeNull()
  })

  it('still shows the form when the preview cannot be loaded for another reason', async () => {
    previewStaffInvitation.mockRejectedValue(new ApiRequestError(503, 'Service unavailable'))

    renderAt('#token=some-token')

    expect(await screen.findByRole('heading', { name: 'Join your team on Zenvyro' })).toBeTruthy()
    expect(await screen.findByRole('button', { name: 'Join the team' })).toBeTruthy()
  })
})
