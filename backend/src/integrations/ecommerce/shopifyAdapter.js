import { EcommerceProviderError } from './ecommerceProvider.js'

// Shopify Admin REST API, read only (needs the read_orders scope, and read_customers is not needed).
// The domain is checked strictly: the token is sent there, so it must never be another host.
const API_VERSION = '2025-01'
const REQUEST_TIMEOUT_MILLISECONDS = 8_000
const DOMAIN_PATTERN = /^[a-z0-9][a-z0-9-]{0,60}\.myshopify\.com$/
const CUSTOMER_ID_PATTERN = /^\d{1,20}$/

export function normalizeShopDomain(text) {
  const cleaned = String(text ?? '')
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
  return DOMAIN_PATTERN.test(cleaned) ? cleaned : null
}

function toOrder(order) {
  return {
    id: String(order.id),
    name: String(order.name ?? ''),
    placedAt: order.created_at ?? null,
    status: order.cancelled_at ? 'cancelled' : order.closed_at ? 'closed' : 'open',
    paymentStatus: order.financial_status ?? null,
    fulfillmentStatus: order.fulfillment_status ?? 'unfulfilled',
    total: { amount: String(order.total_price ?? ''), currency: order.currency ?? '' },
    items: (order.line_items ?? []).slice(0, 20).map((item) => ({ title: String(item.title ?? ''), quantity: Number(item.quantity ?? 0) })),
    tracking: (order.fulfillments ?? []).flatMap((fulfillment) =>
      (fulfillment.tracking_numbers ?? []).map((number, index) => ({
        company: fulfillment.tracking_company ?? null,
        number: String(number),
        url: fulfillment.tracking_urls?.[index] ?? fulfillment.tracking_url ?? null,
      })),
    ),
  }
}

export function createShopifyAdapter({ fetchImplementation = fetch } = {}) {
  async function call({ shopDomain, token, path }) {
    const safeDomain = normalizeShopDomain(shopDomain)
    if (!safeDomain) {
      throw new EcommerceProviderError('not_found', 'The shop address is not valid.')
    }
    let response
    try {
      response = await fetchImplementation(`https://${safeDomain}/admin/api/${API_VERSION}/${path}`, {
        headers: { 'X-Shopify-Access-Token': token, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MILLISECONDS),
      })
    } catch (error) {
      throw new EcommerceProviderError('unavailable', 'The shop did not answer.', { cause: error })
    }
    if (response.status === 401 || response.status === 403) {
      throw new EcommerceProviderError('invalid_token', 'The shop refused the access token.')
    }
    if (response.status === 404) {
      throw new EcommerceProviderError('not_found', 'The shop was not found.')
    }
    if (response.status === 429) {
      throw new EcommerceProviderError('rate_limited', 'The shop asked us to slow down.')
    }
    if (!response.ok) {
      throw new EcommerceProviderError('unavailable', `The shop answered with status ${response.status}.`)
    }
    return response.json()
  }

  return {
    name: 'shopify',
    normalizeShopDomain,
    async checkConnection({ shopDomain, token }) {
      await call({ shopDomain, token, path: 'shop.json' })
      // The token must be able to read orders, otherwise the connection would look fine and then never work.
      await call({ shopDomain, token, path: 'orders/count.json?status=any' })
    },
    async listCustomerOrders({ shopDomain, token, customerId, limit = 5 }) {
      if (!CUSTOMER_ID_PATTERN.test(String(customerId))) {
        return []
      }
      const fields = 'id,name,created_at,cancelled_at,closed_at,financial_status,fulfillment_status,total_price,currency,line_items,fulfillments'
      const body = await call({
        shopDomain,
        token,
        path: `customers/${customerId}/orders.json?status=any&limit=${Math.min(Math.max(limit, 1), 20)}&fields=${fields}`,
      })
      return (body.orders ?? []).map(toOrder)
    },
  }
}
