import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getOnboarding, setChecklistDismissed } from '../api/onboardingApi.js'
import { OverviewPage } from './OverviewPage.jsx'

const STEPS = { brandVoice: true, rule: false, article: false, widget: true, teammate: false }
const session = { currentUser: null }
const showToast = vi.fn()

vi.mock('../api/onboardingApi.js', () => ({ getOnboarding: vi.fn(), setChecklistDismissed: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../hooks/useConversationCounts.js', () => ({
  useConversationCounts: () => ({ counts: null, rating: null, escalatedConversations: [], isLoading: false }),
}))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

const show = () => render(<OverviewPage />, { wrapper: MemoryRouter })

beforeEach(() => {
  session.currentUser = { name: 'Ada Owner', role: 'owner' }
  getOnboarding.mockResolvedValue({ onboarding: { steps: STEPS, isDismissed: false } })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('the setup checklist (#241)', () => {
  it('shows what the server knows, and hides it for the team', async () => {
    setChecklistDismissed.mockResolvedValue({})
    show()
    expect(await screen.findByText('2 of 5 steps done')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss checklist' }))
    expect(screen.queryByText('Get started')).toBeNull()
    await waitFor(() => expect(setChecklistDismissed).toHaveBeenCalledWith(true))
  })

  it('comes back when hiding fails', async () => {
    setChecklistDismissed.mockRejectedValue(new Error('No connection.'))
    show()
    fireEvent.click(await screen.findByRole('button', { name: 'Dismiss checklist' }))
    expect(await screen.findByText('Get started')).toBeTruthy()
    expect(showToast).toHaveBeenCalledWith({ tone: 'error', message: 'No connection.' })
  })

  it.each([
    ['dismissed', { steps: STEPS, isDismissed: true }],
    ['done', { steps: Object.fromEntries(Object.keys(STEPS).map((key) => [key, true])), isDismissed: false }],
  ])('is not shown when it is %s', async (_name, onboarding) => {
    getOnboarding.mockResolvedValue({ onboarding })
    show()
    await waitFor(() => expect(getOnboarding).toHaveBeenCalled())
    await Promise.resolve()
    expect(screen.queryByText('Get started')).toBeNull()
  })

  it('cannot be dismissed by an agent', async () => {
    session.currentUser = { name: 'Bo', role: 'agent' }
    show()
    await screen.findByText('Get started')
    expect(screen.queryByRole('button', { name: 'Dismiss checklist' })).toBeNull()
  })
})
