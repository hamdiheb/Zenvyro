import { createShopifyAdapter } from './shopifyAdapter.js'

// The providers the app knows. Tests replace the adapter with setEcommerceProviderForTests.
let providers = { shopify: createShopifyAdapter() }

export const ECOMMERCE_PROVIDER_NAMES = Object.freeze(['shopify'])

export function getEcommerceProvider(name) {
  return providers[name] ?? null
}

export function setEcommerceProviderForTests(name, adapter) {
  providers = { ...providers, [name]: adapter ?? createShopifyAdapter() }
}
