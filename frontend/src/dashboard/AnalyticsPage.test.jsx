import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getAnalytics } from '../api/analyticsApi.js'
import { AnalyticsPage } from './AnalyticsPage.jsx'

// The analytics page (#215).

const currentUser = { current: { id: 'owner-id', role: 'owner' } }
vi.mock('../api/analyticsApi.js', () => ({ getAnalytics: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => ({ currentUser: currentUser.current }) }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

const DATA = {
  range: { firstDay: '2027-03-01', lastDay: '2027-03-03' },
  volume: {
    created: 12, resolved: 9,
    days: [{ day: '2027-03-01', created: 5, resolved: 4 }, { day: '2027-03-02', created: 7, resolved: 5 }, { day: '2027-03-03', created: 0, resolved: 0 }],
  },
  firstReplySeconds: { measured: 10, median: 45, p90: 400 },
  resolutionSeconds: { measured: 9, median: 5400, p90: 90000 },
  resolvedBy: { aiOnly: 6, withPerson: 3 },
  escalations: { total: 4, reasons: [{ code: 'human_request', label: 'The customer asked for a person', total: 3 }, { code: 'unknown', label: 'Before reasons were recorded', total: 1 }] },
  rules: { followed: [{ ruleId: 'r1', title: 'Returns in 30 days', total: 5 }, { ruleId: 'r2', title: null, total: 1 }], keywordsMatched: [{ keyword: 'lawyer', total: 2 }] },
  reviewBypasses: 2,
  csat: { ratings: 3, average: 4.33, scores: [{ score: 1, total: 0 }, { score: 2, total: 0 }, { score: 3, total: 0 }, { score: 4, total: 2 }, { score: 5, total: 1 }] },
  aiUsage: { calls: 30, failedCalls: 1, inputTokens: 9000, outputTokens: 3000, days: [{ day: '2027-03-01', calls: 10, inputTokens: 1, outputTokens: 1 }, { day: '2027-03-02', calls: 20, inputTokens: 1, outputTokens: 1 }] },
}

beforeEach(() => {
  currentUser.current = { id: 'owner-id', role: 'owner' }
  getAnalytics.mockResolvedValue(DATA)
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('analytics page', () => {
  it('asks for the last 30 days and shows the numbers in words', async () => {
    render(<AnalyticsPage />)
    expect(await screen.findByText('New conversations')).toBeTruthy()
    const [{ from, to }] = getAnalytics.mock.calls[0]
    expect(from).toMatch(/^\d{4}-\d{2}-\d{2}$/)
    expect(Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000)).toBe(29)
    expect(screen.getByText('12')).toBeTruthy()
    expect(screen.getByText('9 resolved')).toBeTruthy()
    expect(screen.getByText('67%')).toBeTruthy()
    expect(screen.getByText('6 of 9 resolved')).toBeTruthy()
    expect(screen.getByText('45 s')).toBeTruthy()
    expect(screen.getByText('9 in 10 within 6 min')).toBeTruthy()
    expect(screen.getByText('1 h 30 min')).toBeTruthy()
    expect(screen.getByText('4.33 / 5')).toBeTruthy()
    expect(screen.getByText('2 reviews skipped by the team')).toBeTruthy()
  })

  it('lists reasons, rules and keywords with their counts, and names a deleted rule honestly', async () => {
    render(<AnalyticsPage />)
    const reasons = within(await screen.findByRole('region', { name: 'Why the AI handed over' }))
    expect(reasons.getByText('The customer asked for a person').parentElement.textContent).toContain('3')
    expect(reasons.getByText('Before reasons were recorded')).toBeTruthy()
    const rules = within(screen.getByRole('region', { name: 'Business rules the AI followed' }))
    expect(rules.getByText('Returns in 30 days')).toBeTruthy()
    expect(rules.getByText('A rule that was deleted')).toBeTruthy()
    expect(within(screen.getByRole('region', { name: 'Keyword rules that matched' })).getByText('"lawyer"')).toBeTruthy()
  })

  it('gives screen readers the daily numbers in European dates', async () => {
    render(<AnalyticsPage />)
    const table = await screen.findByRole('table', { name: /Conversations per day/ })
    expect(within(table).getByRole('row', { name: /01\/03\/2027 5 4/ })).toBeTruthy()
  })

  it('asks again for another period and for chosen dates', async () => {
    render(<AnalyticsPage />)
    await screen.findByText('New conversations')
    fireEvent.change(screen.getByLabelText('Period'), { target: { value: '7' } })
    await waitFor(() => expect(getAnalytics).toHaveBeenCalledTimes(2))
    const [{ from, to }] = getAnalytics.mock.calls[1]
    expect(Math.round((new Date(`${to}T00:00:00Z`) - new Date(`${from}T00:00:00Z`)) / 86400000)).toBe(6)
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } })
    await waitFor(() => expect(getAnalytics).toHaveBeenCalledTimes(3))
    expect(getAnalytics.mock.calls[2][0].from).toBe('2026-12-01')
    expect(screen.getByLabelText('Period').value).toBe('custom')
  })

  it('does not ask while the first day is after the last day', async () => {
    render(<AnalyticsPage />)
    await screen.findByText('New conversations')
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2020-01-01' } })
    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(getAnalytics).toHaveBeenCalledTimes(1)
  })

  it('shows empty lists as plain sentences and dashes where nothing was measured', async () => {
    getAnalytics.mockResolvedValue({
      ...DATA,
      volume: { created: 0, resolved: 0, days: DATA.volume.days.map((day) => ({ ...day, created: 0, resolved: 0 })) },
      firstReplySeconds: { measured: 0, median: null, p90: null },
      resolvedBy: { aiOnly: 0, withPerson: 0 },
      escalations: { total: 0, reasons: [] },
      csat: { ratings: 0, average: null, scores: DATA.csat.scores.map((row) => ({ ...row, total: 0 })) },
    })
    render(<AnalyticsPage />)
    expect(await screen.findByText('No hand-overs in these days.')).toBeTruthy()
    expect(screen.getByText('No ratings in these days.')).toBeTruthy()
    expect(screen.getByText('Nothing measured')).toBeTruthy()
    expect(screen.getByText('No resolved conversations')).toBeTruthy()
    expect(screen.getAllByText('Nothing in these days.').length).toBeGreaterThan(0)
  })

  it('shows the error message when the server refuses', async () => {
    getAnalytics.mockRejectedValue(new Error('The range can be at most 366 days.'))
    render(<AnalyticsPage />)
    expect((await screen.findByRole('alert')).textContent).toContain('366')
  })

  it('is for owners and admins, and asks the server for nothing otherwise', () => {
    currentUser.current = { id: 'agent-id', role: 'agent' }
    render(<AnalyticsPage />)
    expect(screen.getByText('Only owners and admins can see the analytics')).toBeTruthy()
    expect(getAnalytics).not.toHaveBeenCalled()
  })
})
