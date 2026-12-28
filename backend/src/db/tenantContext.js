import { AsyncLocalStorage } from 'node:async_hooks'

// Which business the running request or job works for (#243). The pool tells Postgres before each use of a
// connection (databasePool.js), and row-level security then hides every other business's rows (migration 058).
// Nothing set means no restriction: signing in, finding a widget key and cleanup jobs look across businesses.
// Queries still filter by business_id themselves; this is the second wall, not the first.
const tenantStorage = new AsyncLocalStorage()

export function runForBusiness(businessId, callback) {
  return businessId ? tenantStorage.run(businessId, callback) : callback()
}

// For the few questions about all businesses asked while working for one, for example "is this email already used?".
// The query must be made inside the callback; a transaction that is already open stays with its business.
export function runAcrossBusinesses(callback) {
  return tenantStorage.exit(callback)
}

export function currentBusinessId() {
  return tenantStorage.getStore() ?? null
}
