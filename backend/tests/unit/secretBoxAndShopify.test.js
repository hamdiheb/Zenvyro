import { decryptSecret, encryptSecret, parseEncryptionKey } from '../../src/utils/secretBox.js'
import { createShopifyAdapter, normalizeShopDomain } from '../../src/integrations/ecommerce/shopifyAdapter.js'

const key = parseEncryptionKey(Buffer.alloc(32, 3).toString('base64'))

describe('secretBox', () => {
  it('round trips, and never writes the text in clear', () => {
    const stored = encryptSecret('shpat_abcdef123456', key)
    expect(stored).not.toContain('shpat')
    expect(decryptSecret(stored, key)).toBe('shpat_abcdef123456')
  })
  it('uses a new IV each time', () => {
    expect(encryptSecret('same', key)).not.toBe(encryptSecret('same', key))
  })
  it('refuses a changed text and a wrong key', () => {
    const stored = encryptSecret('secret-token', key)
    const parts = stored.split('.')
    parts[3] = Buffer.from('tampered-bytes').toString('base64url')
    expect(() => decryptSecret(parts.join('.'), key)).toThrow()
    expect(() => decryptSecret(stored, parseEncryptionKey(Buffer.alloc(32, 9).toString('base64')))).toThrow()
  })
  it('wants a 32 byte key', () => {
    expect(() => parseEncryptionKey('c2hvcnQ=')).toThrow(/32 bytes/)
  })
})

describe('shopify adapter', () => {
  it.each([
    ['my-shop.myshopify.com', 'my-shop.myshopify.com'],
    ['https://My-Shop.myshopify.com/admin', 'my-shop.myshopify.com'],
    ['evil.com', null],
    ['my-shop.myshopify.com.evil.com', null],
    ['evil.com/my-shop.myshopify.com', null],
    ['user@my-shop.myshopify.com', null],
    ['', null],
  ])('reads the domain %s', (text, expected) => {
    expect(normalizeShopDomain(text)).toBe(expected)
  })

  const answer = (status, body = {}) => ({ status, 'ok': status < 300, json: async () => body })

  it('sends the token only to the shop and maps orders without personal data', async () => {
    const calls = []
    const adapter = createShopifyAdapter({
      fetchImplementation: async (url, options) => {
        calls.push({ url, token: options.headers['X-Shopify-Access-Token'] })
        return answer(200, { orders: [{
          id: 9, name: '#1001', created_at: '2026-12-01T10:00:00Z', financial_status: 'paid', fulfillment_status: 'fulfilled',
          total_price: '25.00', currency: 'EUR', email: 'x@example.test', shipping_address: { city: 'Somewhere' },
          line_items: [{ title: 'Mug', quantity: 2, sku: 'S' }],
          fulfillments: [{ tracking_company: 'DHL', tracking_numbers: ['T1'], tracking_urls: ['https://track.example/T1'] }],
        }] })
      },
    })
    const orders = await adapter.listCustomerOrders({ shopDomain: 'a.myshopify.com', token: 'tok', customerId: '55' })
    expect(calls[0].url.startsWith('https://a.myshopify.com/admin/api/')).toBe(true)
    expect(calls[0].url).toContain('/customers/55/orders.json')
    expect(orders).toEqual([{
      id: '9', name: '#1001', placedAt: '2026-12-01T10:00:00Z', status: 'open', paymentStatus: 'paid', fulfillmentStatus: 'fulfilled',
      total: { amount: '25.00', currency: 'EUR' }, items: [{ title: 'Mug', quantity: 2 }],
      tracking: [{ company: 'DHL', number: 'T1', url: 'https://track.example/T1' }],
    }])
    expect(JSON.stringify(orders)).not.toContain('example.test')
  })

  it('does not call the shop for a customer id that is not a number', async () => {
    const adapter = createShopifyAdapter({ fetchImplementation: async () => { throw new Error('must not be called') } })
    expect(await adapter.listCustomerOrders({ shopDomain: 'a.myshopify.com', token: 't', customerId: '../shop' })).toEqual([])
  })

  it.each([[401, 'invalid_token'], [403, 'invalid_token'], [404, 'not_found'], [429, 'rate_limited'], [500, 'unavailable']])(
    'turns status %s into %s',
    async (status, reason) => {
      const adapter = createShopifyAdapter({ fetchImplementation: async () => answer(status) })
      await expect(adapter.checkConnection({ shopDomain: 'a.myshopify.com', token: 't' })).rejects.toMatchObject({ reason })
    },
  )

  it('turns a network error into unavailable', async () => {
    const adapter = createShopifyAdapter({ fetchImplementation: async () => { throw new Error('down') } })
    await expect(adapter.checkConnection({ shopDomain: 'a.myshopify.com', token: 't' })).rejects.toMatchObject({ reason: 'unavailable' })
  })
})
