import { buildQueryString, requestJson } from './apiClient.js'

const CUSTOMERS_BASE_PATH = '/api/customers'

// The customers of the business, newest first (#231):
// { customers: [{ id, name, email, isBlocked, conversationCount, lastConversationAt, createdAt }], nextCursor }.
/** @param {{ search?: string, cursor?: string | null, limit?: number, signal?: AbortSignal }} [page] */
export function listCustomers({ search, cursor, limit, signal } = {}) {
  return requestJson(`${CUSTOMERS_BASE_PATH}${buildQueryString({ search, cursor, limit })}`, { signal })
}

// { customer }, 404 when there is none (anymore).
export function getCustomer(customerId) {
  return requestJson(`${CUSTOMERS_BASE_PATH}/${encodeURIComponent(customerId)}`)
}
