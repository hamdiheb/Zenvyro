import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createIdentitySecret, getIdentityVerification, removeIdentitySecret } from '../api/businessApi.js'
import { CustomerIdentityCard } from '../components/inbox/CustomerIdentityCard'
import { IdentityVerificationCard } from './IdentityVerificationCard.jsx'

// Signed customer identity (#217): the settings card and the staff card.

vi.mock('../api/businessApi.js', () => ({
  getIdentityVerification: vi.fn(),
  createIdentitySecret: vi.fn(),
  removeIdentitySecret: vi.fn(),
}))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast: vi.fn() }) }))

const SECRET = `zis_${'k'.repeat(43)}`
const DISABLED = { isEnabled: false, createdAt: null, rotatedAt: null }
const ENABLED = { isEnabled: true, createdAt: '2027-03-15T10:00:00Z', rotatedAt: null }

beforeEach(() => {
  getIdentityVerification.mockResolvedValue({ identityVerification: DISABLED })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('signed customer identity settings', () => {
  it('turns on, shows the secret once with the code to sign ids, and never again', async () => {
    createIdentitySecret.mockResolvedValue({ identityVerification: { secret: SECRET, createdAt: '2027-03-15T10:00:00Z', rotatedAt: null } })
    const { unmount } = render(<IdentityVerificationCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Turn on' }))
    expect(await screen.findByText(SECRET)).toBeTruthy()
    expect(screen.getByRole('alert').textContent).toContain('only this once')
    expect(screen.getByText(/createHmac\('sha256'/)).toBeTruthy()
    expect(screen.getByText(/window\.zenvyroIdentity/)).toBeTruthy()
    expect(screen.getByText(/made on 15\/03\/2027/)).toBeTruthy()
    unmount()
    getIdentityVerification.mockResolvedValue({ identityVerification: ENABLED })
    render(<IdentityVerificationCard />)
    expect(await screen.findByText(/On\. The secret was made/)).toBeTruthy()
    expect(screen.queryByText(SECRET)).toBeNull()
  })

  it('shows the code for another language', async () => {
    getIdentityVerification.mockResolvedValue({ identityVerification: ENABLED })
    render(<IdentityVerificationCard />)
    await screen.findByText(/On\. The secret/)
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'php' } })
    expect(screen.getByText(/hash_hmac\('sha256'/)).toBeTruthy()
    fireEvent.change(screen.getByLabelText('Language'), { target: { value: 'python' } })
    expect(screen.getByText(/hmac\.new\(/)).toBeTruthy()
  })

  it('asks before replacing, tells what stops working, and shows the new secret', async () => {
    getIdentityVerification.mockResolvedValue({ identityVerification: ENABLED })
    createIdentitySecret.mockResolvedValue({ identityVerification: { secret: SECRET, createdAt: ENABLED.createdAt, rotatedAt: '2027-04-01T10:00:00Z' } })
    render(<IdentityVerificationCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Replace secret' }))
    const dialog = within(screen.getByRole('dialog'))
    expect(dialog.getByText(/Signatures made with the old one stop working/)).toBeTruthy()
    expect(createIdentitySecret).not.toHaveBeenCalled()
    fireEvent.click(dialog.getByRole('button', { name: 'Replace secret' }))
    expect(await screen.findByText(SECRET)).toBeTruthy()
    expect(screen.getByText(/replaced on 01\/04\/2027/)).toBeTruthy()
  })

  it('turns off after a confirmation', async () => {
    getIdentityVerification.mockResolvedValue({ identityVerification: ENABLED })
    removeIdentitySecret.mockResolvedValue(undefined)
    render(<IdentityVerificationCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Turn off' }))
    fireEvent.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Turn off' }))
    await waitFor(() => expect(removeIdentitySecret).toHaveBeenCalledTimes(1))
    expect(await screen.findByRole('button', { name: 'Turn on' })).toBeTruthy()
  })

  it('shows the error when the status cannot be read', async () => {
    getIdentityVerification.mockRejectedValue(new Error('Not allowed.'))
    render(<IdentityVerificationCard />)
    expect((await screen.findByRole('alert')).textContent).toBe('Not allowed.')
  })
})

describe('customer identity in the inbox', () => {
  it('says verified, with the id, only for a verified conversation', () => {
    render(<CustomerIdentityCard isVerified externalId="cust-42" />)
    expect(screen.getByText('Verified by the website')).toBeTruthy()
    expect(screen.getByText('cust-42')).toBeTruthy()
  })

  it('warns not to share account details when it is not verified', () => {
    render(<CustomerIdentityCard isVerified={false} externalId={null} />)
    expect(screen.getByText('Not verified')).toBeTruthy()
    expect(screen.getByText(/Do not share account or order details/)).toBeTruthy()
  })
})
