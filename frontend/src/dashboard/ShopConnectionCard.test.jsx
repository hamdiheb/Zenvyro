import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { connectShop, disconnectShop, getShopConnection } from '../api/businessApi.js'
import { getConversationOrders } from '../api/conversationsApi.js'
import { OrderHistoryCard } from '../components/inbox/OrderHistoryCard'
import { describeAuditEvent } from '../utils/auditEventSentences.js'
import { ShopConnectionCard } from './ShopConnectionCard.jsx'

// The online shop (#218): the settings card and the inbox card.

vi.mock('../api/businessApi.js', () => ({ getShopConnection: vi.fn(), connectShop: vi.fn(), disconnectShop: vi.fn() }))
vi.mock('../api/conversationsApi.js', () => ({ getConversationOrders: vi.fn() }))
vi.mock('../hooks/useToast.jsx', () => ({ useToast: () => ({ showToast: vi.fn() }) }))

const OFF = { isAvailable: true, isConnected: false, provider: null, shopDomain: null, connectedAt: null, updatedAt: null }
const LINKED = { ...OFF, isConnected: true, provider: 'shopify', shopDomain: 'my-shop.myshopify.com', connectedAt: '2027-03-15T10:00:00Z' }
const ORDER = {
  id: '1', name: '#1001', placedAt: '2027-03-01T10:00:00Z', status: 'open', paymentStatus: 'paid', fulfillmentStatus: 'fulfilled',
  total: { amount: '25.00', currency: 'EUR' }, items: [{ title: 'Mug', quantity: 2 }],
  tracking: [{ company: 'DHL', number: 'T123', url: 'https://track.example/T123' }],
}

beforeEach(() => {
  getShopConnection.mockResolvedValue({ shop: OFF })
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

describe('shop connection settings', () => {
  it('connects with the address and token, then shows the shop and no token', async () => {
    connectShop.mockResolvedValue({ shop: LINKED })
    render(<ShopConnectionCard />)
    fireEvent.change(await screen.findByLabelText('Shop address'), { target: { value: 'my-shop.myshopify.com' } })
    fireEvent.change(screen.getByLabelText('Admin API access token'), { target: { value: 'shpat_0123456789' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect shop' }))
    expect(await screen.findByText(/my-shop.myshopify.com/)).toBeTruthy()
    expect(connectShop).toHaveBeenCalledWith({ shopDomain: 'my-shop.myshopify.com', token: 'shpat_0123456789' })
    expect(screen.queryByDisplayValue('shpat_0123456789')).toBeNull()
    expect(screen.getByText(/15\/03\/2027/)).toBeTruthy()
  })

  it('shows the server message when the shop refuses the token', async () => {
    connectShop.mockRejectedValue(new Error('The shop refused this token.'))
    render(<ShopConnectionCard />)
    fireEvent.change(await screen.findByLabelText('Shop address'), { target: { value: 'my-shop.myshopify.com' } })
    fireEvent.change(screen.getByLabelText('Admin API access token'), { target: { value: 'shpat_0123456789' } })
    fireEvent.click(screen.getByRole('button', { name: 'Connect shop' }))
    expect(await screen.findByText('The shop refused this token.')).toBeTruthy()
  })

  it('disconnects after a confirmation', async () => {
    getShopConnection.mockResolvedValue({ shop: LINKED })
    disconnectShop.mockResolvedValue({})
    render(<ShopConnectionCard />)
    fireEvent.click(await screen.findByRole('button', { name: 'Disconnect' }))
    fireEvent.click(screen.getAllByRole('button', { name: 'Disconnect' }).at(-1))
    await waitFor(() => expect(disconnectShop).toHaveBeenCalled())
    expect(await screen.findByLabelText('Shop address')).toBeTruthy()
  })

  it('says so when the server has no encryption key', async () => {
    getShopConnection.mockResolvedValue({ shop: { ...OFF, isAvailable: false } })
    render(<ShopConnectionCard />)
    expect(await screen.findByText(/not switched on/)).toBeTruthy()
    expect(screen.queryByLabelText('Shop address')).toBeNull()
  })
})

describe('order history card', () => {
  it('lists the orders with status, total in euros, items and a tracking link', async () => {
    getConversationOrders.mockResolvedValue({ orders: { state: 'ok', orders: [ORDER] } })
    render(<OrderHistoryCard conversationId="c1" />)
    expect(await screen.findByText('#1001')).toBeTruthy()
    expect(screen.getByText('01/03/2027')).toBeTruthy()
    expect(screen.getByText(/Shipped, payment paid, €25\.00/)).toBeTruthy()
    expect(screen.getByText('2 × Mug')).toBeTruthy()
    expect(screen.getByRole('link', { name: 'T123' }).getAttribute('href')).toBe('https://track.example/T123')
  })

  it.each([
    ['not_verified', /only for customers your website has verified/],
    ['not_connected', /No shop is connected/],
    ['unavailable', /did not answer/],
  ])('explains the state %s', async (state, pattern) => {
    getConversationOrders.mockResolvedValue({ orders: { state, orders: [] } })
    render(<OrderHistoryCard conversationId="c1" />)
    expect(await screen.findByText(pattern)).toBeTruthy()
  })

  it('asks again for another conversation', async () => {
    getConversationOrders.mockResolvedValue({ orders: { state: 'ok', orders: [ORDER] } })
    const view = render(<OrderHistoryCard conversationId="c1" />)
    await screen.findByText('#1001')
    view.rerender(<OrderHistoryCard conversationId="c2" />)
    await waitFor(() => expect(getConversationOrders).toHaveBeenCalledTimes(2))
    expect(getConversationOrders.mock.calls[1][0]).toBe('c2')
  })
})

describe('activity log sentences', () => {
  it('describes the shop events', () => {
    expect(describeAuditEvent({ action: 'integration.shop_connected', details: { shopDomain: 'a.myshopify.com' } }, () => '')).toBe('connected the online shop a.myshopify.com')
    expect(describeAuditEvent({ action: 'integration.shop_disconnected', details: {} }, () => '')).toBe('disconnected the online shop')
  })
})
