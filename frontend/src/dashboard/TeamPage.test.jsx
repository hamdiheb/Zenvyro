import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cancelInvitation, listInvitations, resendInvitation, transferOwnership } from '../api/usersApi.js'
import { createTeam, deleteTeam, getRouting, listTeams, saveRouting, updateTeam } from '../api/teamsApi.js'
import { ApiRequestError } from '../api/apiClient.js'
import { TeamPage } from './TeamPage.jsx'

// #207: pending invitations (send again, cancel) and handing the workspace to an admin.

const OWNER = { id: 'owner-id', name: 'Olivia Owner', email: 'olivia@shop.test', role: 'owner', isEmailVerified: true }
const VERIFIED_ADMIN = { id: 'admin-id', name: 'Ada Admin', email: 'ada@shop.test', role: 'admin', isEmailVerified: true }
const UNVERIFIED_ADMIN = { id: 'new-admin-id', name: 'Una New', email: 'una@shop.test', role: 'admin', isEmailVerified: false }
const OPEN_INVITATION = {
  id: 'invitation-1',
  email: 'sam@example.test',
  role: 'agent',
  expiresAt: '2027-03-22T10:00:00Z',
  isExpired: false,
}
const EXPIRED_INVITATION = {
  id: 'invitation-2',
  email: 'lee@example.test',
  role: 'admin',
  expiresAt: '2027-03-01T10:00:00Z',
  isExpired: true,
}

const session = { currentUser: OWNER, setCurrentUserRole: vi.fn() }
const showToast = vi.fn()
const reloadMembers = vi.fn()

vi.mock('../api/usersApi.js', () => ({
  listInvitations: vi.fn(),
  cancelInvitation: vi.fn(),
  resendInvitation: vi.fn(),
  transferOwnership: vi.fn(),
  createInvitation: vi.fn(),
}))
vi.mock('../api/teamsApi.js', () => ({
  listTeams: vi.fn(),
  createTeam: vi.fn(),
  updateTeam: vi.fn(),
  deleteTeam: vi.fn(),
  getRouting: vi.fn(),
  saveRouting: vi.fn(),
}))
vi.mock('../hooks/useTeamMembers.js', () => ({
  useTeamMembers: () => ({
    members: [VERIFIED_ADMIN, OWNER, UNVERIFIED_ADMIN],
    isLoading: false,
    errorMessage: '',
    changeRole: vi.fn(),
    removeMember: vi.fn(),
    reloadMembers,
  }),
}))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../hooks/useDocumentTitle.js', () => ({ useDocumentTitle: () => {} }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

beforeEach(() => {
  session.currentUser = OWNER
  listInvitations.mockResolvedValue({ invitations: [OPEN_INVITATION, EXPIRED_INVITATION] })
  listTeams.mockResolvedValue({ teams: [] })
  getRouting.mockResolvedValue({ routing: { autoAssign: false, defaultTeamId: null } })
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function findInvitationRow(email) {
  const table = await screen.findByRole('table', { name: 'Pending invitations' })
  return within(table).getByText(email).closest('tr')
}

describe('TeamPage pending invitations', () => {
  it('lists open and expired invitations with their European expiry date', async () => {
    render(<TeamPage />)

    const openRow = await findInvitationRow('sam@example.test')
    expect(openRow.textContent).toContain('22/03/2027')
    expect((await findInvitationRow('lee@example.test')).textContent).toContain('Expired')
  })

  it('shows the new link when an invitation is sent again while email is off', async () => {
    resendInvitation.mockResolvedValue({ invitation: OPEN_INVITATION, invitationLink: 'https://app.test/accept-invitation#token=new' })
    render(<TeamPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Send the invitation for lee@example.test again' }))

    expect(await screen.findByRole('dialog', { name: 'New invitation link' })).toBeTruthy()
    expect(screen.getByText('https://app.test/accept-invitation#token=new')).toBeTruthy()
    expect(resendInvitation).toHaveBeenCalledWith('invitation-2')
  })

  it('cancels an invitation after confirming, then loads the list again', async () => {
    cancelInvitation.mockResolvedValue(null)
    render(<TeamPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Cancel the invitation for sam@example.test' }))
    const dialog = await screen.findByRole('dialog')
    listInvitations.mockResolvedValue({ invitations: [EXPIRED_INVITATION] })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel invitation' }))

    await waitFor(() => expect(screen.queryByText('sam@example.test')).toBeNull())
    expect(cancelInvitation).toHaveBeenCalledWith('invitation-1')
    expect(showToast).toHaveBeenCalledWith({ tone: 'success', message: 'The invitation for sam@example.test was cancelled.' })
  })

  it('hides the section while there are no pending invitations', async () => {
    listInvitations.mockResolvedValue({ invitations: [] })
    render(<TeamPage />)

    await waitFor(() => expect(listInvitations).toHaveBeenCalled())
    expect(screen.queryByRole('heading', { name: 'Pending invitations' })).toBeNull()
  })
})

describe('TeamPage ownership transfer', () => {
  it('offers "Make owner" only for admins with a confirmed email', async () => {
    render(<TeamPage />)

    expect(await screen.findAllByRole('button', { name: 'Make owner' })).toHaveLength(1)
    expect(screen.getByText('Email not confirmed')).toBeTruthy()
  })

  it('hands the workspace over with the password, and the owner becomes an admin', async () => {
    transferOwnership.mockResolvedValue({
      newOwner: { id: 'admin-id', name: 'Ada Admin', role: 'owner' },
      formerOwner: { id: 'owner-id', role: 'admin' },
    })
    render(<TeamPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Make owner' }))
    const dialog = await screen.findByRole('dialog', { name: 'Make Ada Admin the owner?' })
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'secret-password' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make owner' }))

    await waitFor(() => expect(session.setCurrentUserRole).toHaveBeenCalledWith('admin'))
    expect(transferOwnership).toHaveBeenCalledWith({ userId: 'admin-id', password: 'secret-password' })
    expect(reloadMembers).toHaveBeenCalled()
    expect(showToast).toHaveBeenCalledWith({ tone: 'success', message: 'Ada Admin is now the owner. You are an admin.' })
  })

  it('shows a wrong password in the dialog and keeps the owner', async () => {
    transferOwnership.mockRejectedValue(new ApiRequestError(403, 'The password is not correct.'))
    render(<TeamPage />)

    fireEvent.click(await screen.findByRole('button', { name: 'Make owner' }))
    const dialog = await screen.findByRole('dialog')
    fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: 'wrong' } })
    fireEvent.click(within(dialog).getByRole('button', { name: 'Make owner' }))

    expect(await within(dialog).findByText('The password is not correct.')).toBeTruthy()
    expect(session.setCurrentUserRole).not.toHaveBeenCalled()
  })

  it('does not offer it to admins', async () => {
    session.currentUser = VERIFIED_ADMIN
    render(<TeamPage />)

    await screen.findByRole('table', { name: 'Pending invitations' })
    expect(screen.queryByRole('button', { name: 'Make owner' })).toBeNull()
  })
})

describe('TeamPage teams (#230)', () => {
  const BILLING = { id: 'team-1', name: 'Billing', memberIds: ['admin-id'] }

  it('adds a team with its people, and asks for a name', async () => {
    createTeam.mockResolvedValue({ team: BILLING })
    render(<TeamPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'New team' }))
    const drawer = screen.getByRole('dialog')
    fireEvent.click(within(drawer).getByRole('button', { name: 'Add team' }))
    expect(within(drawer).getByText('Give the team a name.')).toBeTruthy()
    expect(createTeam).not.toHaveBeenCalled()

    fireEvent.change(within(drawer).getByLabelText('Name'), { target: { value: ' Billing ' } })
    fireEvent.click(within(drawer).getByLabelText('Ada Admin'))
    fireEvent.click(within(drawer).getByRole('button', { name: 'Add team' }))
    await waitFor(() => expect(createTeam).toHaveBeenCalledWith({ name: 'Billing', memberIds: ['admin-id'] }))
    await waitFor(() => expect(listTeams).toHaveBeenCalledTimes(2))
  })

  it('changes the people of a team, and leaves out someone who is no longer in the workspace', async () => {
    listTeams.mockResolvedValue({ teams: [{ ...BILLING, memberIds: ['admin-id', 'gone-id'] }] })
    updateTeam.mockResolvedValue({ team: BILLING })
    render(<TeamPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Billing' }))
    fireEvent.click(screen.getByLabelText('Olivia Owner'))
    fireEvent.click(screen.getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateTeam).toHaveBeenCalledWith('team-1', { name: 'Billing', memberIds: ['admin-id', 'owner-id'] }))
  })

  it('asks before deleting a team', async () => {
    listTeams.mockResolvedValue({ teams: [BILLING] })
    deleteTeam.mockResolvedValue(null)
    render(<TeamPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Billing' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(deleteTeam).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete team' }))
    await waitFor(() => expect(deleteTeam).toHaveBeenCalledWith('team-1'))
  })

  it('turns automatic assignment on, then sends it to one team', async () => {
    listTeams.mockResolvedValue({ teams: [BILLING] })
    saveRouting.mockImplementation(async (routing) => ({ routing }))
    render(<TeamPage />)
    fireEvent.click(await screen.findByRole('switch', { name: 'Assign conversations automatically' }))
    await waitFor(() => expect(saveRouting).toHaveBeenCalledWith({ autoAssign: true, defaultTeamId: null }))
    fireEvent.change(await screen.findByLabelText('Conversations without a team go to'), { target: { value: 'team-1' } })
    await waitFor(() => expect(saveRouting).toHaveBeenLastCalledWith({ autoAssign: true, defaultTeamId: 'team-1' }))
  })

  it('shows agents the teams, without any control', async () => {
    session.currentUser = { ...VERIFIED_ADMIN, role: 'agent' }
    listTeams.mockResolvedValue({ teams: [BILLING] })
    render(<TeamPage />)
    const table = await screen.findByRole('table', { name: 'Teams' })
    expect(within(table).getByText('Ada Admin')).toBeTruthy()
    expect(within(table).queryByRole('button')).toBeNull()
    expect(screen.queryByRole('button', { name: 'New team' })).toBeNull()
    expect(getRouting).not.toHaveBeenCalled()
  })
})
