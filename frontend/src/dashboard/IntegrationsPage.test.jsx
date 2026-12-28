import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { Buffer } from 'node:buffer'
import { createHmac, timingSafeEqual } from 'node:crypto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createApiKey,
  createWebhook,
  deleteApiKey,
  listApiKeys,
  listWebhookDeliveries,
  listWebhooks,
  updateWebhook,
} from '../api/integrationsApi.js'
import { ApiRequestError } from '../api/apiClient.js'
import { describeWebhookDelivery, WEBHOOK_SIGNATURE_SNIPPET } from '../utils/webhookTexts.js'
import { IntegrationsPage } from './IntegrationsPage.jsx'

// #240: keys and secrets show once, and the page says what a webhook's problem is.

const API_KEY = { id: 'key-1', name: 'Reports', keyStart: 'zvk_abcdef', scopes: ['customers:read'], createdByName: 'Ada', lastUsedAt: null, createdAt: '2027-03-15T10:00:00Z' }
const WEBHOOK = { id: 'hook-1', url: 'https://shop.example/hook', events: ['conversation.created'], isEnabled: true, failureCount: 0, createdAt: '2027-03-15T10:00:00Z' }
const session = { currentUser: null }
const showToast = vi.fn()

vi.mock('../api/integrationsApi.js', () => ({
  listApiKeys: vi.fn(),
  createApiKey: vi.fn(),
  deleteApiKey: vi.fn(),
  listWebhooks: vi.fn(),
  createWebhook: vi.fn(),
  updateWebhook: vi.fn(),
  deleteWebhook: vi.fn(),
  sendTestWebhook: vi.fn(),
  listWebhookDeliveries: vi.fn(),
}))
vi.mock('../hooks/useCurrentUser.jsx', () => ({ useCurrentUser: () => session }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast }) }))
vi.mock('../components/layout/StaffPage', () => ({ StaffPage: ({ children }) => <div>{children}</div> }))

beforeEach(() => {
  session.currentUser = { id: 'owner-id', role: 'owner' }
  listApiKeys.mockResolvedValue({ apiKeys: [] })
  listWebhooks.mockResolvedValue({ isAvailable: true, webhooks: [WEBHOOK] })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('API keys', () => {
  it('shows a new key once, then only its start', async () => {
    createApiKey.mockResolvedValue({ apiKey: API_KEY, key: 'zvk_abcdef-the-rest' })
    render(<IntegrationsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'New API key' }))
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }))
    expect(screen.getByText('Give the key a name, and choose what it can read.')).toBeTruthy()

    fireEvent.change(screen.getByLabelText('Name'), { target: { value: ' Reports ' } })
    fireEvent.click(screen.getByLabelText(/Read customers/))
    fireEvent.click(screen.getByRole('button', { name: 'Create key' }))
    expect(await screen.findByText('zvk_abcdef-the-rest')).toBeTruthy()
    expect(createApiKey).toHaveBeenCalledWith({ name: 'Reports', scopes: ['customers:read'] })
    expect(screen.getByText(/\/api\/v1\/customers$/)).toBeTruthy()

    fireEvent.click(screen.getByRole('button', { name: 'New API key' }))
    expect(screen.queryByText('zvk_abcdef-the-rest')).toBeNull()
  })

  it('asks before deleting', async () => {
    listApiKeys.mockResolvedValue({ apiKeys: [API_KEY] })
    deleteApiKey.mockResolvedValue(null)
    render(<IntegrationsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'Delete Reports' }))
    expect(deleteApiKey).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Delete key' }))
    expect(await screen.findByText('No keys yet.')).toBeTruthy()
  })
})

describe('webhooks', () => {
  it('shows the signing secret once, and a refused address in the form', async () => {
    createWebhook.mockRejectedValueOnce(new ApiRequestError(400, 'The address must be a public https:// address.'))
    createWebhook.mockResolvedValueOnce({ webhook: { ...WEBHOOK, id: 'hook-2' }, secret: 'whsec_new' })
    render(<IntegrationsPage />)
    fireEvent.click(await screen.findByRole('button', { name: 'New webhook' }))
    const form = screen.getByRole('form', { name: 'New webhook' })
    fireEvent.change(within(form).getByLabelText('Address'), { target: { value: 'https://localhost' } })
    fireEvent.click(within(form).getByRole('button', { name: 'Create webhook' }))
    expect(await within(form).findByText(/must be a public/)).toBeTruthy()
    fireEvent.click(within(form).getByRole('button', { name: 'Create webhook' }))
    expect(await screen.findByText('whsec_new')).toBeTruthy()
    expect(screen.getAllByRole('article')).toHaveLength(2)
  })

  it('says why it was switched off, and switches it on again', async () => {
    listWebhooks.mockResolvedValue({ isAvailable: true, webhooks: [{ ...WEBHOOK, isEnabled: false, failureCount: 20 }] })
    updateWebhook.mockResolvedValue({ webhook: WEBHOOK })
    render(<IntegrationsPage />)
    expect(await screen.findByText(/20 events in a row/)).toBeTruthy()
    fireEvent.click(screen.getByRole('switch'))
    await waitFor(() => expect(updateWebhook).toHaveBeenCalledWith('hook-1', { isEnabled: true }))
    await waitFor(() => expect(screen.queryByText(/20 events in a row/)).toBeNull())
  })

  it('keeps at least one event, and lists the latest deliveries', async () => {
    listWebhookDeliveries.mockResolvedValue({
      deliveries: [{ id: 'one', eventType: 'ping', status: 'pending', attemptCount: 1, responseStatus: 500, errorCode: null, lastAttemptAt: '2027-03-15T10:00:00Z', createdAt: '2027-03-15T10:00:00Z' }],
    })
    render(<IntegrationsPage />)
    fireEvent.click(await screen.findByLabelText('A new conversation starts'))
    expect(updateWebhook).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Latest deliveries' }))
    expect(await screen.findByText(/Will be tried again, 1 try so far: your server answered 500/)).toBeTruthy()
  })
})

it('hides everything from agents', () => {
  session.currentUser = { id: 'agent-id', role: 'agent' }
  render(<IntegrationsPage />)
  expect(screen.getByText('Only owners and admins can manage this')).toBeTruthy()
  expect(listApiKeys).not.toHaveBeenCalled()
})

it.each([
  [{ status: 'delivered', attemptCount: 1, responseStatus: 200 }, 'Received (200)'],
  [{ status: 'pending', attemptCount: 0 }, 'On its way'],
  [{ status: 'failed', attemptCount: 8, errorCode: 'timeout' }, 'Given up after 8 tries: your server did not answer in 10 seconds'],
])('describes a delivery', (delivery, sentence) => {
  expect(describeWebhookDelivery(delivery)).toBe(sentence)
})

it('gives a signature check that works', () => {
  const source = WEBHOOK_SIGNATURE_SNIPPET.replace(/^import.*$/m, '').replace('export function', 'return function').replace(/\n\/\/ isFromZenvyro.*$/s, '')
  const isFromZenvyro = new Function('createHmac', 'timingSafeEqual', 'Buffer', source)(createHmac, timingSafeEqual, Buffer)
  const time = Math.floor(Date.now() / 1000)
  const sign = (signedAt) => `t=${signedAt},v1=${createHmac('sha256', 'whsec_a').update(`${signedAt}.{"a":1}`).digest('hex')}`
  expect(isFromZenvyro('{"a":1}', sign(time), 'whsec_a')).toBe(true)
  expect(isFromZenvyro('{"a":2}', sign(time), 'whsec_a')).toBe(false)
  expect(isFromZenvyro('{"a":1}', sign(time - 600), 'whsec_a')).toBe(false)
  expect(isFromZenvyro('{"a":1}', undefined, 'whsec_a')).toBe(false)
})
