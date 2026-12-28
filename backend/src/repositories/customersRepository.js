import { buildContainsPattern } from '../utils/conversationSearch.js'

// SQL for the customers table. The executor is either the pool or a transaction client.

export async function findCustomerForBusiness(databaseExecutor, { businessId, customerId }) {
  const result = await databaseExecutor.query(
    `SELECT id, business_id, name, email, external_id
     FROM customers
     WHERE id = $1 AND business_id = $2`,
    [customerId, businessId],
  )
  return result.rows[0] ?? null
}

// Returns the customer with this external id, creating it when there is none, in one statement.
// The unique index customers_business_external_id_idx makes this safe under concurrency: a second
// request for the same external id waits for the first and then gets the same row.
// An existing customer keeps its name and email; only updated_at changes.
export async function upsertCustomerByExternalId(databaseExecutor, { businessId, name, email, externalId }) {
  const result = await databaseExecutor.query(
    `INSERT INTO customers (business_id, name, email, external_id)
     VALUES ($1, $2, $3, $4)
     ON CONFLICT (business_id, external_id) WHERE external_id IS NOT NULL
     DO UPDATE SET updated_at = now()
     RETURNING id, business_id, name, email, external_id`,
    [businessId, name, email ?? null, externalId],
  )
  return result.rows[0]
}

// Holds a transaction-level advisory lock for one email in one business until COMMIT or ROLLBACK.
// Email is not unique (widget emails are unverified, see #51), so ON CONFLICT cannot be used for it.
// This lock serializes staff find-or-create requests for the same email instead.
// The executor MUST be a transaction client: on the pool the lock would be released at once.
export async function lockCustomerEmailForBusiness(databaseExecutor, { businessId, email }) {
  await databaseExecutor.query(
    `SELECT pg_advisory_xact_lock(hashtextextended('customers.email:' || $1::text || ':' || lower($2::text), 0))`,
    [businessId, email],
  )
}

// Finds the oldest customer in this business with this email, ignoring case.
export async function findCustomerByEmailForBusiness(databaseExecutor, { businessId, email }) {
  const result = await databaseExecutor.query(
    `SELECT id, business_id, name, email, external_id
     FROM customers
     WHERE business_id = $1
       AND email IS NOT NULL
       AND lower(email) = lower($2::text)
     ORDER BY created_at, id
     LIMIT 1`,
    [businessId, email],
  )
  return result.rows[0] ?? null
}

export async function insertCustomer(databaseExecutor, { businessId, name, email, externalId }) {
  const result = await databaseExecutor.query(
    `INSERT INTO customers (business_id, name, email, external_id)
     VALUES ($1, $2, $3, $4)
     RETURNING id, business_id, name, email, external_id`,
    [businessId, name, email ?? null, externalId ?? null],
  )
  return result.rows[0]
}

// Blocks or unblocks a customer (#166). Returns null when there is no such customer, else { hasChanged }.
export async function setCustomerBlocked(transactionClient, { businessId, customerId, isBlocked }) {
  const locked = await transactionClient.query('SELECT blocked_at FROM customers WHERE id = $1 AND business_id = $2 FOR UPDATE', [
    customerId,
    businessId,
  ])
  if (locked.rowCount === 0) {
    return null
  }
  if ((locked.rows[0].blocked_at !== null) === isBlocked) {
    return { hasChanged: false }
  }
  await transactionClient.query(
    'UPDATE customers SET blocked_at = CASE WHEN $3 THEN now() END, updated_at = now() WHERE id = $1 AND business_id = $2',
    [customerId, businessId, isBlocked],
  )
  return { hasChanged: true }
}

// Whether the customer with this signed id (#217) is blocked.
export async function isExternalCustomerBlocked(databaseExecutor, { businessId, externalId }) {
  const result = await databaseExecutor.query(
    'SELECT 1 FROM customers WHERE business_id = $1 AND external_id = $2 AND blocked_at IS NOT NULL',
    [businessId, externalId],
  )
  return result.rowCount > 0
}

// A customer with how many conversations they had and when the last one was active (#231). The counts are read per
// customer, so on a page only for the customers on it.
const SELECT_CUSTOMER_PROFILE = `
  SELECT page.id, page.name, page.email, page.blocked_at, page.created_at, page.created_at::text AS sort_value,
         activity.conversation_count, activity.last_conversation_at
  FROM page
  CROSS JOIN LATERAL (
    SELECT COUNT(*)::int AS conversation_count, MAX(conversations.last_message_at) AS last_conversation_at
    FROM conversations
    WHERE conversations.customer_id = page.id AND conversations.business_id = $1
  ) AS activity`

// Newest customers first. search: the name or the email contains it.
export async function findCustomersPageForBusiness(databaseExecutor, { businessId, search, cursor, fetchCount }) {
  const parameters = [businessId, fetchCount]
  const conditions = ['business_id = $1']
  if (search) {
    parameters.push(buildContainsPattern(search))
    conditions.push(`(name ILIKE $${parameters.length} OR email ILIKE $${parameters.length})`)
  }
  if (cursor) {
    parameters.push(cursor.sortValue, cursor.id)
    conditions.push(`(created_at, id) < ($${parameters.length - 1}::timestamptz, $${parameters.length}::uuid)`)
  }
  const result = await databaseExecutor.query(
    `WITH page AS (
       SELECT id, name, email, blocked_at, created_at
       FROM customers
       WHERE ${conditions.join(' AND ')}
       ORDER BY created_at DESC, id DESC
       LIMIT $2
     )
     ${SELECT_CUSTOMER_PROFILE}
     ORDER BY page.created_at DESC, page.id DESC`,
    parameters,
  )
  return result.rows
}

export async function findCustomerProfile(databaseExecutor, { businessId, customerId }) {
  const result = await databaseExecutor.query(
    `WITH page AS (SELECT id, name, email, blocked_at, created_at FROM customers WHERE business_id = $1 AND id = $2)
     ${SELECT_CUSTOMER_PROFILE}`,
    [businessId, customerId],
  )
  return result.rows[0] ?? null
}
