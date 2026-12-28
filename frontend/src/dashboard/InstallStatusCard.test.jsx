import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, expect, it, vi } from 'vitest'
import { getOnboarding } from '../api/onboardingApi.js'
import { InstallStatusCard } from './InstallStatusCard.jsx'

vi.mock('../api/onboardingApi.js', () => ({ getOnboarding: vi.fn() }))
afterEach(cleanup)

const answer = (widget) => ({ onboarding: { widget: { firstSeenAt: null, lastSeenAt: null, origin: null, ...widget } } })

it('says that the chat was not seen yet, and finds it after checking again (#241)', async () => {
  getOnboarding.mockResolvedValueOnce(answer({}))
  getOnboarding.mockResolvedValueOnce(answer({ firstSeenAt: '2027-03-15T10:00:00Z', lastSeenAt: '2027-03-15T10:00:00Z', origin: 'https://shop.example' }))
  render(<InstallStatusCard />)
  await screen.findByText(/Not seen on a website yet/)
  fireEvent.click(screen.getByRole('button', { name: 'Check again' }))
  expect(await screen.findByText(/seen on https:\/\/shop\.example, last on 15\/03\/2027/)).toBeTruthy()
})

it('shows why it could not check', async () => {
  getOnboarding.mockRejectedValue(new Error('No connection.'))
  render(<InstallStatusCard />)
  expect(await screen.findByText('No connection.')).toBeTruthy()
})
