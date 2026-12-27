import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getBusiness, updatePrivacyNoticeUrl } from '../api/businessApi.js'
import { InstallWidgetPage } from './InstallWidgetPage.jsx'

const BUSINESS = {
  id: 'business-id',
  name: 'Shop',
  widgetKey: 'wk_test',
  allowedWidgetOrigins: [],
  privacyNoticeUrl: null,
  previousWidgetKeyExpiresAt: null,
  isOwnerEmailVerified: true,
}

vi.mock('../api/businessApi.js', () => ({
  getBusiness: vi.fn(),
  renameBusiness: vi.fn(),
  rotateWidgetKey: vi.fn(),
  updateAllowedWidgetOrigins: vi.fn(),
  updatePrivacyNoticeUrl: vi.fn(),
  getWidgetAppearance: vi.fn(() => new Promise(() => {})),
  saveWidgetAppearance: vi.fn(),
  getIdentityVerification: vi.fn(() => new Promise(() => {})),
  createIdentitySecret: vi.fn(),
  removeIdentitySecret: vi.fn(),
  getShopConnection: vi.fn(() => new Promise(() => {})),
  connectShop: vi.fn(),
  disconnectShop: vi.fn(),
}))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => ({ currentUser: { role: 'owner' }, setBusinessName: () => {} }) }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast: () => {} }) }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

beforeEach(() => getBusiness.mockResolvedValue({ business: BUSINESS }))
afterEach(cleanup)

describe('the privacy notice setting (#209)', () => {
  it('saves the address, shows it again, and leaves every card on the page once', async () => {
    updatePrivacyNoticeUrl.mockImplementation((privacyNoticeUrl) => Promise.resolve({ business: { ...BUSINESS, privacyNoticeUrl } }))
    render(<InstallWidgetPage />)
    fireEvent.change(await screen.findByLabelText('Address of your privacy notice'), { target: { value: ' https://shop.example/privacy ' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save privacy notice' }))

    await screen.findByDisplayValue('https://shop.example/privacy')
    expect(updatePrivacyNoticeUrl).toHaveBeenCalledWith('https://shop.example/privacy')
    expect(screen.getAllByText('Allowed websites')).toHaveLength(1)
    expect(screen.getAllByText('Privacy notice')).toHaveLength(1)
  })

  it('shows why an address was refused and keeps what was typed', async () => {
    updatePrivacyNoticeUrl.mockRejectedValue(new Error('It must start with https://'))
    render(<InstallWidgetPage />)
    fireEvent.change(await screen.findByLabelText('Address of your privacy notice'), { target: { value: 'http://shop.example' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save privacy notice' }))
    await screen.findByText('It must start with https://')
    expect(screen.getByDisplayValue('http://shop.example')).toBeTruthy()
  })
})
