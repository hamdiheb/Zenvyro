import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  getConversationRetention,
  getWorkspaceDeletion,
  listDataRequests,
  previewConversationRetention,
  setConversationRetention,
} from '../api/dataRequestsApi.js'
import { DataPrivacyPage } from './DataPrivacyPage.jsx'

// #210: the owner chooses how long resolved conversations are kept. A shorter time deletes data, so it must be confirmed.

const session = { currentUser: { role: 'owner' }, businessName: 'Shop', setWorkspaceDeletionDueAt: vi.fn() }
const showToast = vi.fn()

vi.mock('../api/dataRequestsApi.js', () => ({
  cancelWorkspaceDeletion: vi.fn(),
  getConversationRetention: vi.fn(),
  getWorkspaceDeletion: vi.fn(),
  listDataRequests: vi.fn(),
  previewConversationRetention: vi.fn(),
  scheduleWorkspaceDeletion: vi.fn(),
  setConversationRetention: vi.fn(),
}))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../hooks/useDocumentTitle.js', () => ({ useDocumentTitle: () => {} }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

beforeEach(() => {
  session.currentUser = { role: 'owner' }
  getConversationRetention.mockResolvedValue({ retention: { conversationRetentionMonths: 24 } })
  getWorkspaceDeletion.mockResolvedValue({ deletion: { deletionRequestedAt: null, deletionDueAt: null } })
  listDataRequests.mockResolvedValue({ entries: [] })
  setConversationRetention.mockImplementation((months) => Promise.resolve({ retention: { conversationRetentionMonths: months } }))
})

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

async function chooseAndSave(months) {
  fireEvent.change(await screen.findByLabelText('Keep resolved conversations for'), { target: { value: String(months) } })
  fireEvent.click(screen.getByRole('button', { name: 'Save' }))
}

describe('how long conversations are kept', () => {
  it('shows how many conversations a shorter time deletes, and saves only after confirming', async () => {
    previewConversationRetention.mockResolvedValue({ conversationCount: 7 })
    render(<DataPrivacyPage />)
    await chooseAndSave(12)

    await screen.findByText(/7 resolved conversations will be permanently deleted/)
    expect(previewConversationRetention).toHaveBeenCalledWith(12)
    expect(setConversationRetention).not.toHaveBeenCalled()

    listDataRequests.mockResolvedValue({
      entries: [
        { id: '1', action: 'conversation_retention_changed', actorName: 'Olivia Owner', details: { fromMonths: 24, toMonths: 12 }, createdAt: '2027-03-15T10:00:00Z' },
      ],
    })
    fireEvent.click(screen.getByRole('button', { name: 'Keep for a shorter time' }))
    await screen.findByText('From 2 years to 1 year')
    expect(setConversationRetention).toHaveBeenCalledWith(12)
  })

  it('changes nothing when the owner cancels', async () => {
    previewConversationRetention.mockResolvedValue({ conversationCount: 7 })
    render(<DataPrivacyPage />)
    await chooseAndSave(12)
    await screen.findByText(/will be permanently deleted/)
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(screen.queryByText(/will be permanently deleted/)).toBeNull())
    expect(setConversationRetention).not.toHaveBeenCalled()
  })

  it('does not save when the preview fails', async () => {
    previewConversationRetention.mockRejectedValue(new Error('Try again.'))
    render(<DataPrivacyPage />)
    await chooseAndSave(12)
    await waitFor(() => expect(showToast).toHaveBeenCalledWith({ tone: 'error', message: 'Try again.' }))
    expect(setConversationRetention).not.toHaveBeenCalled()
  })

  it('saves a longer time at once', async () => {
    render(<DataPrivacyPage />)
    await chooseAndSave(36)
    await waitFor(() => expect(setConversationRetention).toHaveBeenCalledWith(36))
    expect(previewConversationRetention).not.toHaveBeenCalled()
  })

  it('is read-only for an admin', async () => {
    session.currentUser = { role: 'admin' }
    render(<DataPrivacyPage />)
    await screen.findByText('Only the owner can change this.')
    expect(screen.queryByLabelText('Keep resolved conversations for')).toBeNull()
  })
})
