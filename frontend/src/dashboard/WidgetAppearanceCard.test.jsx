import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getWidgetAppearance, saveWidgetAppearance } from '../api/businessApi.js'
import { WidgetAppearanceCard } from './WidgetAppearanceCard.jsx'

// How the chat looks and when the team is available (#208).

const showToast = vi.fn()
vi.mock('../api/businessApi.js', () => ({ getWidgetAppearance: vi.fn(), saveWidgetAppearance: vi.fn() }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))

const DEFAULTS = {
  brandColor: null, position: 'right', greeting: null, launcherText: null, replyTimeText: null, requireName: false,
  requireEmail: false, offlineMessage: null, timezone: 'Europe/Madrid', businessHours: null, showOnlineStatus: true,
}
const saveButton = () => screen.getByRole('button', { name: 'Save chat settings' })
const type = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } })

beforeEach(() => {
  getWidgetAppearance.mockResolvedValue({ settings: DEFAULTS })
  saveWidgetAppearance.mockImplementation((settings) => Promise.resolve({ settings }))
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('look and availability', () => {
  it('saves the changes, and cannot be saved again until something changes', async () => {
    render(<WidgetAppearanceCard />)
    await screen.findByLabelText('Brand colour')
    expect(saveButton().disabled).toBe(true)

    type('Brand colour', '#0A7D5A')
    type('Words next to the chat button', 'Need help?')
    fireEvent.click(screen.getByRole('switch', { name: 'Ask for the email' }))
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'left' } })
    fireEvent.click(saveButton())

    await waitFor(() => expect(saveWidgetAppearance).toHaveBeenCalledTimes(1))
    expect(saveWidgetAppearance).toHaveBeenCalledWith({
      ...DEFAULTS, brandColor: '#0A7D5A', launcherText: 'Need help?', requireEmail: true, position: 'left',
    })
    await waitFor(() => expect(saveButton().disabled).toBe(true))
    expect(showToast).toHaveBeenCalledWith({ tone: 'success', message: 'Chat settings saved' })
  })

  it('does not save a colour that is not one, and says why', async () => {
    render(<WidgetAppearanceCard />)
    await screen.findByLabelText('Brand colour')
    type('Brand colour', 'red')
    expect(screen.getByText(/Use a colour like #5b5bf6/)).toBeTruthy()
    expect(saveButton().disabled).toBe(true)
    type('Brand colour', '')
    expect(screen.queryByText(/Use a colour like/)).toBeNull()
  })

  it('offers the days once hours are switched on, and saves the open days only', async () => {
    render(<WidgetAppearanceCard />)
    await screen.findByLabelText('Brand colour')
    expect(screen.queryByLabelText('Monday opens')).toBeNull()

    fireEvent.click(screen.getByRole('switch', { name: 'Only available at set hours' }))
    expect(screen.getByLabelText('Monday opens').value).toBe('09:00')
    expect(screen.getByLabelText('Saturday', { selector: 'input' }).checked).toBe(false)

    fireEvent.change(screen.getByLabelText('Monday closes'), { target: { value: '14:00' } })
    fireEvent.click(screen.getByLabelText('Tuesday', { selector: 'input' }))
    fireEvent.click(saveButton())

    await waitFor(() => expect(saveWidgetAppearance).toHaveBeenCalled())
    const { businessHours } = saveWidgetAppearance.mock.calls[0][0]
    expect(businessHours.monday).toEqual({ open: '09:00', close: '14:00' })
    expect(businessHours.tuesday).toBeNull()
    expect(businessHours.wednesday).toEqual({ open: '09:00', close: '18:00' })
    expect(businessHours.sunday).toBeNull()
  })

  it('shows the server\'s reason when saving fails, and keeps the changes', async () => {
    saveWidgetAppearance.mockRejectedValue(new Error('timezone must be a time zone name such as Europe/Madrid.'))
    render(<WidgetAppearanceCard />)
    await screen.findByLabelText('Brand colour')
    type('Greeting', 'Hello!')
    fireEvent.click(saveButton())
    expect(await within(document.body).findByRole('alert')).toBeTruthy()
    expect(screen.getByLabelText('Greeting').value).toBe('Hello!')
  })

  it('shows what went wrong when the settings cannot be loaded', async () => {
    getWidgetAppearance.mockRejectedValue(new Error('Could not load.'))
    render(<WidgetAppearanceCard />)
    expect((await screen.findByRole('alert')).textContent).toBe('Could not load.')
  })
})
