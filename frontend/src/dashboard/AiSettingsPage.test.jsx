import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { replaceAiSettings } from '../api/businessSettingsApi.js'
import { ApiRequestError } from '../api/apiClient.js'
import { AiSettingsPage } from './AiSettingsPage.jsx'

// #194: a save based on settings someone else saved since is refused (409), and the page explains it.

const LOADED_SETTINGS = { brandVoiceGuidelines: 'Warm', updatedAt: '2027-03-15T10:00:00.123Z' }
const reloadSettings = vi.fn()
const showToast = vi.fn()

vi.mock('../api/businessSettingsApi.js', () => ({ replaceAiSettings: vi.fn() }))
vi.mock('../hooks/useAiSettings.js', () => ({
  useAiSettings: () => ({ settings: LOADED_SETTINGS, setSettings: vi.fn(), isLoading: false, errorMessage: '', reloadSettings }),
}))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => ({ currentUser: { role: 'admin' } }) }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../hooks/useDocumentTitle.js', () => ({ useDocumentTitle: () => {} }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))
vi.mock('../components/settings/AiSettingsForm', () => ({
  AiSettingsForm: ({ onSave }) => (
    <button type="button" onClick={() => onSave({ brandVoiceGuidelines: 'Mine' })}>
      Save
    </button>
  ),
}))

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('AiSettingsPage', () => {
  it('sends the loaded updatedAt, and explains a conflict instead of saving over it', async () => {
    replaceAiSettings.mockRejectedValue(new ApiRequestError(409, 'Someone else saved the AI settings.'))
    render(<AiSettingsPage />)

    fireEvent.click(screen.getByRole('button', { name: 'Save' }))

    expect(await screen.findByRole('alert')).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('Someone else saved the AI settings while you were editing')
    expect(replaceAiSettings).toHaveBeenCalledWith({ brandVoiceGuidelines: 'Mine' }, { baseUpdatedAt: LOADED_SETTINGS.updatedAt })
    expect(showToast).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Load their changes' }))
    expect(reloadSettings).toHaveBeenCalledTimes(1)
    expect(screen.queryByRole('alert')).toBeNull()
  })
})
