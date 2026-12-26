// The e-commerce provider port (#218). The rest of the app talks only to this shape, so a second shop platform
// is one more adapter and nothing else changes.
//
// A provider is an object with:
//   name                       the stable id stored in the database, for example 'shopify'
//   normalizeShopDomain(text)  the clean domain, or null when the text is not an address of this provider
//   checkConnection({ shopDomain, token })               resolves when the token works; throws EcommerceProviderError
//   listCustomerOrders({ shopDomain, token, customerId, limit })  resolves to an array of Order
//
// Order (the same for every provider, and small on purpose: no address, no email, no phone):
//   { id, name, placedAt, status, paymentStatus, fulfillmentStatus, total: { amount, currency },
//     items: [{ title, quantity }], tracking: [{ company, number, url }] }
//
// customerId is the id of the customer in the shop. For a verified chat it is the id the website signed (#217).

export class EcommerceProviderError extends Error {
  // reason: 'invalid_token' | 'not_found' | 'rate_limited' | 'unavailable'
  constructor(reason, message, options) {
    super(message, options)
    this.name = 'EcommerceProviderError'
    this.reason = reason
  }
}
