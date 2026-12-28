import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { MemoryRouter, Route, Routes } from 'react-router-dom'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getCustomer, listCustomers } from '../api/customersApi.js'
import { listConversations } from '../api/conversationsApi.js'
import { setCustomerBlocked } from '../api/dataRequestsApi.js'
import { CustomerPage } from './CustomerPage.jsx'
import { CustomersPage } from './CustomersPage.jsx'

// #231: the customer list and one customer with their past conversations.

const ADA = {
  id: 'ada-id', name: 'Ada', email: 'ada@shop.test', isBlocked: false, conversationCount: 2,
  lastConversationAt: '2027-03-17T09:00:00Z', createdAt: '2027-03-15T10:00:00Z',
}
const BEN = { ...ADA, id: 'ben-id', name: 'Ben', email: null, isBlocked: true }
const CONVERSATION = {
  id: 'conversation-1', customerId: 'ada-id', customerName: 'Ada', status: 'resolved', mode: 'human', labels: [],
  lastMessage: { preview: 'Thank you!', senderType: 'customer', createdAt: '2027-03-17T09:00:00Z' }, lastMessageAt: '2027-03-17T09:00:00Z',
}
const session = { currentUser: null }

vi.mock('../api/customersApi.js', () => ({ listCustomers: vi.fn(), getCustomer: vi.fn() }))
vi.mock('../api/conversationsApi.js', () => ({ listConversations: vi.fn() }))
vi.mock('../api/dataRequestsApi.js', () => ({ setCustomerBlocked: vi.fn(), deleteCustomer: vi.fn(), exportCustomerData: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast: vi.fn() }) }))
vi.mock('../components/layout/StaffPage', () => ({
  StaffPage: ({ title, subtitle, children }) => (
    <div>
      <h1>{title}</h1>
      <p>{subtitle}</p>
      {children}
    </div>
  ),
}))

const open = (path) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/dashboard/customers" element={<CustomersPage />} />
        <Route path="/dashboard/customers/:customerId" element={<CustomerPage />} />
        <Route path="/agent/conversations/:conversationId" element={<p>The inbox</p>} />
      </Routes>
    </MemoryRouter>,
  )

beforeEach(() => {
  session.currentUser = { id: 'owner-id', role: 'owner' }
  listCustomers.mockResolvedValue({ customers: [ADA], nextCursor: null })
  getCustomer.mockResolvedValue({ customer: ADA })
  listConversations.mockResolvedValue({ conversations: [CONVERSATION], nextCursor: null })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('the customer list', () => {
  it('loads the next page after the first', async () => {
    listCustomers.mockResolvedValueOnce({ customers: [ADA], nextCursor: 'next' }).mockResolvedValueOnce({ customers: [BEN], nextCursor: null })
    open('/dashboard/customers')
    await screen.findByText('Ada')
    fireEvent.click(screen.getByRole('button', { name: 'Load more customers' }))
    expect(await screen.findByText('Ben')).toBeTruthy()
    expect(screen.getByText('Ada')).toBeTruthy()
    expect(screen.getByText('Blocked')).toBeTruthy()
    expect(listCustomers.mock.calls[1][0]).toMatchObject({ cursor: 'next' })
    expect(screen.queryByRole('button', { name: 'Load more customers' })).toBeNull()
  })

  it('searches on the server and says when nobody matches', async () => {
    open('/dashboard/customers')
    await screen.findByText('Ada')
    listCustomers.mockResolvedValue({ customers: [], nextCursor: null })
    fireEvent.change(screen.getByLabelText('Search customers'), { target: { value: ' zoe ' } })
    expect(await screen.findByText('No customer matches your search')).toBeTruthy()
    expect(listCustomers).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'zoe' }))
  })
})

describe('one customer', () => {
  it('shows the past conversations and opens one in the inbox', async () => {
    open('/dashboard/customers')
    fireEvent.click(await screen.findByRole('button', { name: 'Ada' }))
    fireEvent.click(await screen.findByText('Thank you!'))
    expect(await screen.findByText('The inbox')).toBeTruthy()
    expect(listConversations).toHaveBeenCalledWith(expect.objectContaining({ view: 'all', customerId: 'ada-id' }))
  })

  it('shows the new state after blocking', async () => {
    setCustomerBlocked.mockResolvedValue({})
    open('/dashboard/customers/ada-id')
    fireEvent.click(await screen.findByRole('button', { name: 'Block' }))
    getCustomer.mockResolvedValue({ customer: { ...ADA, isBlocked: true } })
    fireEvent.click(screen.getByRole('button', { name: 'Block customer' }))
    expect(await screen.findByText('Blocked. Their chat is closed.')).toBeTruthy()
    expect(setCustomerBlocked).toHaveBeenCalledWith('ada-id', true)
  })

  it('hides blocking and data requests from agents, and says when there is no such customer', async () => {
    session.currentUser = { id: 'agent-id', role: 'agent' }
    open('/dashboard/customers/ada-id')
    await screen.findByText('ada@shop.test')
    expect(screen.queryByRole('button', { name: 'Block' })).toBeNull()
    expect(screen.queryByRole('button', { name: 'Delete customer' })).toBeNull()
    cleanup()
    getCustomer.mockRejectedValue(new Error('Customer not found.'))
    open('/dashboard/customers/gone')
    expect(await screen.findByText('Customer not found.')).toBeTruthy()
    await waitFor(() => expect(screen.getByRole('link', { name: 'All customers' })).toBeTruthy())
  })
})
