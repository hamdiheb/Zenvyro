import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { setCustomerBlocked } from '../../../api/dataRequestsApi.js'
import { CustomerBlockCard } from './CustomerBlockCard.jsx'

const showToast = vi.fn()
vi.mock('../../../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../../../api/dataRequestsApi.js', () => ({ setCustomerBlocked: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('block customer card (#166)', () => {
  it('blocks only after the person confirms', async () => {
    setCustomerBlocked.mockResolvedValue({ customer: { id: 'c1', isBlocked: true } })
    render(<CustomerBlockCard customerId="c1" isBlocked={false} />)

    fireEvent.click(screen.getByRole('button', { name: 'Block' }))
    expect(setCustomerBlocked).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Block customer' }))

    await waitFor(() => expect(setCustomerBlocked).toHaveBeenCalledWith('c1', true))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith(expect.objectContaining({ tone: 'success' })))
  })

  it('unblocks, and says so when it fails', async () => {
    setCustomerBlocked.mockRejectedValue(new Error('No connection.'))
    render(<CustomerBlockCard customerId="c1" isBlocked />)

    fireEvent.click(screen.getByRole('button', { name: 'Unblock' }))

    await waitFor(() => expect(showToast).toHaveBeenCalledWith({ tone: 'error', message: 'No connection.' }))
    expect(setCustomerBlocked).toHaveBeenCalledWith('c1', false)
  })
})
