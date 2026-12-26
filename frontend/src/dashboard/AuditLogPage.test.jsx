import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { listAuditEvents } from '../api/auditLogApi.js'
import { describeAuditEvent } from '../utils/auditEventSentences.js'
import { AuditLogPage } from './AuditLogPage.jsx'

// The activity log (#211).

const currentUser = { current: { id: 'owner-id', role: 'owner' } }
vi.mock('../api/auditLogApi.js', () => ({ listAuditEvents: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => ({ currentUser: currentUser.current }) }))
vi.mock('../hooks/useStaffMembers.js', () => ({
  useStaffMembers: () => ({
    staffMembers: [{ id: 'ana-id', name: 'Ana' }, { id: 'bo-id', name: 'Bo' }],
    nameFor: (id) => ({ 'ana-id': 'Ana', 'bo-id': 'Bo' })[id] ?? '',
  }),
}))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

const EVENT = {
  id: '3', action: 'team.role_changed', actor: { id: 'ana-id', name: 'Ana' }, targetType: 'user', targetId: 'bo-id',
  details: { previousRole: 'agent', newRole: 'admin' }, createdAt: '2027-03-15T10:05:00Z',
}
const OLDER = { id: '2', action: 'auth.signed_in', actor: { id: 'bo-id', name: 'Bo' }, targetType: null, targetId: null, details: {}, createdAt: '2027-03-14T09:00:00Z' }

beforeEach(() => {
  currentUser.current = { id: 'owner-id', role: 'owner' }
  listAuditEvents.mockResolvedValue({ events: [EVENT], nextCursor: null })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('activity log', () => {
  it('shows each event as a sentence with who, and when in the European format', async () => {
    render(<AuditLogPage />)
    expect(await screen.findByText('changed the role of Bo from agent to admin')).toBeTruthy()
    expect(screen.getByRole('cell', { name: 'Ana' })).toBeTruthy()
    expect(screen.getByText(/^15\/03\/2027 \d\d:\d\d$/)).toBeTruthy()
  })

  it('is for owners and admins, and asks the server for nothing otherwise', () => {
    currentUser.current = { id: 'agent-id', role: 'agent' }
    render(<AuditLogPage />)
    expect(screen.getByText('Only owners and admins can see the activity log')).toBeTruthy()
    expect(listAuditEvents).not.toHaveBeenCalled()
  })

  it('loads older activity page by page', async () => {
    listAuditEvents.mockResolvedValueOnce({ events: [EVENT], nextCursor: '3' }).mockResolvedValueOnce({ events: [OLDER], nextCursor: null })
    render(<AuditLogPage />)
    await screen.findByText('changed the role of Bo from agent to admin')
    fireEvent.click(screen.getByRole('button', { name: 'Load older activity' }))
    expect(await screen.findByText('signed in')).toBeTruthy()
    expect(listAuditEvents).toHaveBeenLastCalledWith(expect.objectContaining({ cursor: '3' }))
    expect(screen.queryByRole('button', { name: 'Load older activity' })).toBeNull()
    expect(screen.getByText('changed the role of Bo from agent to admin')).toBeTruthy()
  })

  it('filters by kind, person and days, counting the whole last day', async () => {
    render(<AuditLogPage />)
    await screen.findByText('changed the role of Bo from agent to admin')
    fireEvent.change(screen.getByLabelText('Kind of activity'), { target: { value: 'team' } })
    fireEvent.change(screen.getByLabelText('Person'), { target: { value: 'ana-id' } })
    fireEvent.change(screen.getByLabelText('From'), { target: { value: '2027-03-01' } })
    fireEvent.change(screen.getByLabelText('To'), { target: { value: '2027-03-15' } })
    await waitFor(() => expect(listAuditEvents).toHaveBeenCalledTimes(5))
    const last = listAuditEvents.mock.calls.at(-1)[0]
    expect(last).toMatchObject({ action: 'team', actorUserId: 'ana-id' })
    expect(new Date(last.until).getTime() - new Date(last.from).getTime()).toBeGreaterThanOrEqual(14 * 24 * 3600 * 1000)
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }))
    await waitFor(() => expect(listAuditEvents.mock.calls.at(-1)[0]).toMatchObject({ action: undefined, actorUserId: undefined }))
  })

  it('says when nothing matches, and shows the server\'s message when it fails', async () => {
    listAuditEvents.mockResolvedValueOnce({ events: [], nextCursor: null })
    const { unmount } = render(<AuditLogPage />)
    expect(await screen.findByText('Nothing recorded yet')).toBeTruthy()
    unmount()
    listAuditEvents.mockRejectedValueOnce(new Error('Could not load.'))
    render(<AuditLogPage />)
    expect((await screen.findByRole('alert')).textContent).toBe('Could not load.')
  })
})

describe('sentences', () => {
  const nameFor = (id) => (id === 'bo-id' ? 'Bo' : '')
  it.each([
    [{ action: 'team.invitation_sent', details: { role: 'admin' } }, 'invited an admin to the team'],
    [{ action: 'team.invitation_sent', details: { role: 'agent' } }, 'invited an agent to the team'],
    [{ action: 'team.member_removed', targetId: 'bo-id', details: { role: 'agent' } }, 'removed Bo from the team'],
    [{ action: 'team.member_removed', targetId: 'gone-id', details: {} }, 'removed a team member from the team'],
    [{ action: 'business.updated', details: { fields: ['name', 'privacyNoticeUrl'] } }, 'changed the business name and the privacy notice'],
    [{ action: 'business.widget_key_rotated', details: {} }, 'replaced the widget key'],
    [{ action: 'something.new', details: {} }, 'something.new'],
  ])('%j reads "%s"', (event, sentence) => {
    expect(describeAuditEvent(event, nameFor)).toBe(sentence)
  })
})
