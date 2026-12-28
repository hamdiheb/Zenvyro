import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { confirmTwoStepSetup, getAccount, renewRecoveryCodes, startTwoStepSetup, turnOffTwoStep } from '../api/accountApi.js'
import { ApiRequestError } from '../api/apiClient.js'
import { TwoStepCard } from './TwoStepCard.jsx'

const showToast = vi.fn()
vi.mock('../api/accountApi.js', () => ({
  getAccount: vi.fn(),
  startTwoStepSetup: vi.fn(),
  confirmTwoStepSetup: vi.fn(),
  renewRecoveryCodes: vi.fn(),
  turnOffTwoStep: vi.fn(),
}))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))

const SECRET = 'JBSWY3DPEHPK3PXPJBSWY3DPEHPK3PXP'
const CODES = ['aaaa-bbbb-cccc-dddd', 'eeee-ffff-gggg-hhhh']

function renderCard(twoStep) {
  getAccount.mockResolvedValue({ twoStep })
  const onOtherSessionsEnded = vi.fn()
  render(<TwoStepCard onOtherSessionsEnded={onOtherSessionsEnded} />)
  return { onOtherSessionsEnded }
}

function typePassword(value) {
  fireEvent.change(screen.getByLabelText('Confirm with your password'), { target: { value } })
}

afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('TwoStepCard (#162)', () => {
  it('goes from password to QR code to recovery codes, shown once', async () => {
    startTwoStepSetup.mockResolvedValue({ secret: SECRET, authenticatorUri: `otpauth://totp/Zenvyro:a?secret=${SECRET}` })
    confirmTwoStepSetup.mockRejectedValueOnce(new ApiRequestError(400, 'The code is not correct.')).mockResolvedValueOnce({ recoveryCodes: CODES })
    const { onOtherSessionsEnded } = renderCard({ isAvailable: true, isEnabled: false, recoveryCodesLeft: 0 })

    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }))
    typePassword('my-password')
    fireEvent.click(screen.getByRole('button', { name: 'Continue' }))

    expect(await screen.findByTitle('QR code for your authenticator app')).toBeTruthy()
    expect(startTwoStepSetup).toHaveBeenCalledWith({ password: 'my-password' })
    expect(screen.getByText('JBSW Y3DP EHPK 3PXP JBSW Y3DP EHPK 3PXP')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Code from the app'), { target: { value: '000000' } })
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByText('The code is not correct.')).toBeTruthy()
    expect(onOtherSessionsEnded).not.toHaveBeenCalled()

    fireEvent.change(screen.getByLabelText('Code from the app'), { target: { value: '123456' } })
    fireEvent.click(screen.getByRole('button', { name: 'Turn on' }))
    expect(await screen.findByText(/aaaa-bbbb-cccc-dddd/)).toBeTruthy()
    expect(onOtherSessionsEnded).toHaveBeenCalledTimes(1)

    fireEvent.click(screen.getByRole('button', { name: 'I saved them' }))
    expect(screen.queryByText(/aaaa-bbbb-cccc-dddd/)).toBeNull()
    expect(screen.getByText(/2 recovery codes left/)).toBeTruthy()
  })

  it('renews the codes and turns off, each with the password', async () => {
    renewRecoveryCodes.mockResolvedValue({ recoveryCodes: CODES })
    turnOffTwoStep.mockRejectedValueOnce(new ApiRequestError(403, 'The password is not correct.')).mockResolvedValueOnce(null)
    renderCard({ isAvailable: true, isEnabled: true, recoveryCodesLeft: 1 })

    fireEvent.click(await screen.findByRole('button', { name: 'New recovery codes' }))
    typePassword('my-password')
    fireEvent.click(screen.getByRole('button', { name: 'Create new codes' }))
    fireEvent.click(await screen.findByRole('button', { name: 'I saved them' }))

    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    typePassword('wrong')
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    expect(await screen.findByText('The password is not correct.')).toBeTruthy()
    typePassword('my-password')
    fireEvent.click(screen.getByRole('button', { name: 'Turn off' }))
    await waitFor(() => expect(screen.getByText(/Off\. You sign in/)).toBeTruthy())
  })

  it('says so when the server cannot offer it', async () => {
    renderCard({ isAvailable: false, isEnabled: false, recoveryCodesLeft: 0 })
    expect(await screen.findByText('Not available on this server.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: 'Turn on' })).toBeNull()
  })
})
