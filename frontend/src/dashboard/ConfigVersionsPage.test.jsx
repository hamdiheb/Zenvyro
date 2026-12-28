import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ApiRequestError } from '../api/apiClient.js'
import { listConfigVersions, restoreConfigVersion } from '../api/businessConfigVersionsApi.js'
import { ConfigVersionsPage } from './ConfigVersionsPage.jsx'

// #234: compare two versions, and restore an old one as a new version.

const SETTINGS = {
  brandVoiceGuidelines: 'Warm and brief.',
  aiInstructions: 'never promise refunds.',
  escalationRules: [],
  defaultMode: 'human',
  copilotBypassPolicy: 'not_allowed',
  modelTier: 'standard',
}
const rule = (id, changes = {}) => ({ id, title: `Rule ${id}`, description: `About ${id}`, severity: 'low', isEnabled: true, ...changes })
const version = (versionNumber, snapshot, isActive = false) => ({
  id: `version-${versionNumber}`,
  versionNumber,
  snapshot,
  isActive,
  createdByUserId: null,
  createdAt: '2026-12-28T09:00:00.000Z',
})
const VERSIONS = [
  version(
    3,
    {
      settings: { ...SETTINGS, aiInstructions: 'Never promise refunds.', modelTier: 'premium', handBackPolicy: 'all_staff' },
      rules: [rule('kept', { isEnabled: false }), rule('new')],
    },
    true,
  ),
  version(2, { settings: SETTINGS, rules: [rule('kept'), rule('gone')] }),
  version(1, { settings: SETTINGS, rules: [rule('kept'), rule('gone')] }),
]
const session = { currentUser: null }
const showToast = vi.fn()

vi.mock('../api/businessConfigVersionsApi.js', () => ({ CONFIG_VERSION_LIST_LIMIT: 50, listConfigVersions: vi.fn(), restoreConfigVersion: vi.fn() }))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))
vi.mock('../hooks/useStaffMembers.js', () => ({ useStaffMembers: () => ({ nameFor: () => '' }) }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

async function openVersion(versionNumber) {
  render(<ConfigVersionsPage />)
  fireEvent.click(await screen.findByRole('button', { name: `Version ${versionNumber}` }))
  return within(screen.getByRole('dialog'))
}

beforeEach(() => {
  session.currentUser = { id: 'owner-id', role: 'owner' }
  listConfigVersions.mockResolvedValue({ configVersions: VERSIONS })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('ConfigVersionsPage', () => {
  it('shows only what changed, from the older version to the newer one', async () => {
    const drawer = await openVersion(2)
    fireEvent.change(drawer.getByLabelText('Compare with'), { target: { value: 'version-3' } })

    expect(drawer.getByText('Changes from version 2 to version 3')).toBeTruthy()
    expect(drawer.getByText('never').tagName).toBe('DEL')
    expect(drawer.getByText('Never').tagName).toBe('INS')
    expect(drawer.getByText('Standard').tagName).toBe('DEL')
    expect(drawer.getByText('Premium').tagName).toBe('INS')
    expect(drawer.queryByText('Brand voice guidelines')).toBeNull()
    expect(drawer.queryByText('Hand back to AI')).toBeNull()

    const ruleTexts = drawer.getAllByRole('listitem').map((item) => item.textContent)
    expect(ruleTexts).toEqual(['Rule keptChangedStatusOnOff', 'Rule newAddedAbout new', 'Rule goneRemovedAbout gone'])
  })

  it('says so when two versions are the same', async () => {
    const drawer = await openVersion(2)
    fireEvent.change(drawer.getByLabelText('Compare with'), { target: { value: 'version-1' } })
    expect(drawer.getByText(/Nothing is different/)).toBeTruthy()
  })

  it('restores an old version after a confirmation', async () => {
    restoreConfigVersion.mockResolvedValue({ configVersion: { id: 'version-4', versionNumber: 4 } })
    const drawer = await openVersion(1)
    fireEvent.click(drawer.getByRole('button', { name: 'Restore this version' }))
    expect(restoreConfigVersion).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Restore version' }))
    await waitFor(() => expect(restoreConfigVersion).toHaveBeenCalledWith('version-1'))
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull())
    expect(showToast).toHaveBeenCalledWith({ tone: 'success', message: 'Version 1 restored. Saved as configuration version 4.' })
    expect(listConfigVersions).toHaveBeenCalledTimes(2)
  })

  it('keeps the version open and says why when restoring fails', async () => {
    restoreConfigVersion.mockRejectedValue(new ApiRequestError(409, 'This version is already the one in use.'))
    const drawer = await openVersion(1)
    fireEvent.click(drawer.getByRole('button', { name: 'Restore this version' }))
    fireEvent.click(screen.getByRole('button', { name: 'Restore version' }))
    await waitFor(() => expect(showToast).toHaveBeenCalledWith({ tone: 'error', message: 'This version is already the one in use.' }))
    expect(screen.getByRole('dialog')).toBeTruthy()
  })

  it('offers no restore for the version in use, or to an agent', async () => {
    const drawer = await openVersion(3)
    expect(drawer.queryByRole('button', { name: 'Restore this version' })).toBeNull()
    cleanup()
    session.currentUser = { id: 'agent-id', role: 'agent' }
    const agentDrawer = await openVersion(1)
    expect(agentDrawer.queryByRole('button', { name: 'Restore this version' })).toBeNull()
  })
})
