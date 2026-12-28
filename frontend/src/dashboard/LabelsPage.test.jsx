import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '../api/apiClient.js'
import { createLabel, deleteLabel, listLabels, updateLabel } from '../api/labelsApi.js'
import { LabelsPage } from './LabelsPage.jsx'

// #229: managers rename, recolour and delete labels; agents only add them.

const REFUND = { id: 'label-1', name: 'Refund', colorHex: '#00AA55' }
const session = { currentUser: null }
const showToast = vi.fn()

vi.mock('../api/labelsApi.js', () => ({ listLabels: vi.fn(), createLabel: vi.fn(), updateLabel: vi.fn(), deleteLabel: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ navbarActions, children }) => <div>{navbarActions}{children}</div> }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))

const open = () => render(<LabelsPage />)

beforeEach(() => {
  session.currentUser = { id: 'owner-id', role: 'owner' }
  listLabels.mockResolvedValue({ labels: [REFUND] })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('LabelsPage', () => {
  it('renames and recolours a label', async () => {
    updateLabel.mockResolvedValue({ label: REFUND })
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }))
    const drawer = screen.getByRole('dialog')
    fireEvent.change(within(drawer).getByLabelText('Name'), { target: { value: ' Returns ' } })
    fireEvent.change(within(drawer).getByLabelText('Colour'), { target: { value: '#112233' } })
    fireEvent.click(within(drawer).getByRole('button', { name: 'Save changes' }))
    await waitFor(() => expect(updateLabel).toHaveBeenCalledWith('label-1', { name: 'Returns', colorHex: '#112233' }))
    await waitFor(() => expect(listLabels).toHaveBeenCalledTimes(2))
    expect(screen.queryByRole('dialog')).toBeNull()
  })

  it('keeps the form open when the name is taken, and asks for a name', async () => {
    createLabel.mockRejectedValue(new ApiRequestError(409, 'A label with this name already exists.'))
    open()
    await screen.findByText('Refund')
    fireEvent.click(screen.getByRole('button', { name: 'New label' }))
    fireEvent.click(screen.getByRole('button', { name: 'Add label' }))
    expect(screen.getByText('Give the label a name.')).toBeTruthy()
    expect(createLabel).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: 'Refund' } })
    fireEvent.click(screen.getByRole('button', { name: 'Add label' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith({ tone: 'error', message: 'A label with this name already exists.' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('asks before deleting', async () => {
    deleteLabel.mockResolvedValue(null)
    open()
    fireEvent.click(await screen.findByRole('button', { name: 'Refund' }))
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(deleteLabel).not.toHaveBeenCalled()
    expect(screen.getByText(/removed from every conversation/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: 'Delete label' }))
    await waitFor(() => expect(deleteLabel).toHaveBeenCalledWith('label-1'))
  })

  it('lets an agent add a label but not open one', async () => {
    session.currentUser = { id: 'agent-id', role: 'agent' }
    open()
    await screen.findByText('Refund')
    expect(screen.queryByRole('button', { name: 'Refund' })).toBeNull()
    expect(screen.getByRole('button', { name: 'New label' })).toBeTruthy()
  })
})
