import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { MemoryRouter } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { completeActionRequest, createActionRequest, decideActionRequest, listActionRequests } from '../api/actionRequestsApi.js'
import { ApiRequestError } from '../api/apiClient.js'
import { ConversationRequestsCard } from '../components/requests/ConversationRequestsCard'
import { describeConversationEvent } from '../utils/conversationEventSentences.js'
import { RequestsPage } from './RequestsPage.jsx'

// #236: managers decide, anyone marks an approved request as done, and nothing claims that Zenvyro does it.

const REFUND = {
  id: 'request-1',
  conversationId: 'chat-1',
  customerName: 'Vera',
  kind: 'refund',
  orderName: '#1001',
  details: null,
  status: 'pending',
  isRequestedByAi: true,
  requestedBy: null,
  decidedBy: null,
  decidedAt: null,
  decisionNote: null,
  completedBy: null,
  completedAt: null,
  createdAt: '2027-03-15T10:00:00Z',
}
const session = { currentUser: null }
const showToast = vi.fn()
const listeners = {}

vi.mock('../api/actionRequestsApi.js', () => ({
  listActionRequests: vi.fn(),
  createActionRequest: vi.fn(),
  decideActionRequest: vi.fn(),
  completeActionRequest: vi.fn(),
}))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../hooks/useRealtimeSocket.js', () => ({
  useRealtimeSocket: () => null,
  useRealtimeEventListener: (_socket, eventName, listener) => {
    listeners[eventName] = listener
  },
}))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

const openPage = () => render(<RequestsPage />, { wrapper: MemoryRouter })
const receive = (actionRequest) => act(() => listeners['action_request:changed']({ actionRequest }))

beforeEach(() => {
  session.currentUser = { id: 'owner-id', role: 'owner' }
  listActionRequests.mockResolvedValue({ actionRequests: [REFUND], nextCursor: null })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('RequestsPage', () => {
  it('approves with a note, and the request leaves the list', async () => {
    decideActionRequest.mockResolvedValue({ actionRequest: { ...REFUND, status: 'approved', decidedAt: '2027-03-15T11:00:00Z' } })
    openPage()
    const item = await screen.findByRole('article', { name: 'Refund for order #1001' })
    expect(within(item).getByText(/Asked by the AI, 15\/03\/2027/)).toBeTruthy()
    expect(within(item).getByRole('link', { name: /Vera/ }).getAttribute('href')).toBe('/agent/conversations/chat-1')

    fireEvent.click(within(item).getByRole('button', { name: 'Approve' }))
    expect(screen.getByText(/does not carry it out/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Note for your team (optional)'), { target: { value: ' Full amount ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Approve request' }))
    await waitFor(() => expect(decideActionRequest).toHaveBeenCalledWith('request-1', 'approve', 'Full amount'))
    expect(await screen.findByText('Nothing to decide')).toBeTruthy()
  })

  it('keeps the request when someone else was faster, and says so', async () => {
    decideActionRequest.mockRejectedValue(new ApiRequestError(409, 'This request was already approved or rejected.'))
    openPage()
    fireEvent.click(await screen.findByRole('button', { name: 'Reject' }))
    fireEvent.click(screen.getByRole('button', { name: 'Reject request' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith({ tone: 'error', message: 'This request was already approved or rejected.' }))
  })

  it('lets an agent mark as done, but not decide', async () => {
    session.currentUser = { id: 'agent-id', role: 'agent' }
    openPage()
    expect(await screen.findByText('An owner or admin decides.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Approve' })).toBeNull()

    const approved = { ...REFUND, status: 'approved', decidedAt: '2027-03-15T11:00:00Z' }
    listActionRequests.mockResolvedValue({ actionRequests: [approved], nextCursor: null })
    completeActionRequest.mockResolvedValue({ actionRequest: { ...approved, status: 'completed', completedAt: '2027-03-15T12:00:00Z' } })
    fireEvent.click(screen.getByRole('tab', { name: 'To do' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Mark as done' }))
    expect(await screen.findByText('Nothing to do')).toBeTruthy()
    expect(listActionRequests).toHaveBeenLastCalledWith(expect.objectContaining({ status: 'approved' }))
  })

  it('follows live changes', async () => {
    openPage()
    await screen.findByRole('article')
    receive({ ...REFUND, id: 'request-2', kind: 'cancellation', orderName: null, createdAt: '2027-03-15T12:00:00Z' })
    expect(screen.getAllByRole('article').map((item) => item.getAttribute('aria-label'))).toEqual(['Cancellation', 'Refund for order #1001'])
    receive({ ...REFUND, status: 'rejected' })
    expect(screen.getAllByRole('article')).toHaveLength(1)
  })
})

describe('ConversationRequestsCard', () => {
  it('asks for a refund with a reason, and ignores other conversations', async () => {
    listActionRequests.mockResolvedValue({ actionRequests: [], nextCursor: null })
    createActionRequest.mockResolvedValue({ actionRequest: REFUND })
    render(<ConversationRequestsCard conversationId="chat-1" canDecide={false} />)
    await screen.findByText(/Ask an owner or admin/)
    receive({ ...REFUND, id: 'other', conversationId: 'chat-2' })
    expect(screen.queryByRole('article')).toBeNull()

    fireEvent.click(screen.getByRole('button', { name: 'New request' }))
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    expect(screen.getByText('Say what should be done, and why.')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Order number (optional)'), { target: { value: '#1001' } })
    fireEvent.change(screen.getByLabelText('What should be done, and why'), { target: { value: 'Parcel lost.' } })
    fireEvent.click(screen.getByRole('button', { name: 'Send request' }))
    await waitFor(() => expect(createActionRequest).toHaveBeenCalledWith('chat-1', { kind: 'refund', details: 'Parcel lost.', orderName: '#1001' }))
    expect(await screen.findByRole('article')).toBeTruthy()
  })
})

it.each([
  [{ type: 'action_requested', actorType: 'ai', details: { kind: 'refund' } }, 'Zenvyro AI asked for a refund'],
  [{ type: 'action_requested', actorUserId: 'sam', details: { kind: 'other' } }, 'Sam made a request'],
  [{ type: 'action_completed', actorUserId: 'sam', details: { kind: 'cancellation' } }, 'Sam marked a cancellation as done'],
])('describes a step in the activity', (event, sentence) => {
  expect(describeConversationEvent(event, () => 'Sam')).toBe(sentence)
})
