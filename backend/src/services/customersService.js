import { pool } from '../db/databasePool.js'
import { NotFoundError } from '../shared/errors.js'
import { findCustomerProfile, findCustomersPageForBusiness } from '../repositories/customersRepository.js'
import { encodePaginationCursor } from '../utils/paginationCursor.js'

// The customer list and one customer (#231), for every staff role. Their conversations come from
// GET /api/conversations?customerId=.
function toPublicCustomer(row) {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    isBlocked: row.blocked_at !== null,
    conversationCount: row.conversation_count,
    lastConversationAt: row.last_conversation_at,
    createdAt: row.created_at,
  }
}

export async function listCustomersForBusiness({ businessId, search, limit, cursor }) {
  const rows = await findCustomersPageForBusiness(pool, { businessId, search, cursor, fetchCount: limit + 1 })
  const pageRows = rows.slice(0, limit)
  const lastRow = pageRows.at(-1)
  return {
    customers: pageRows.map(toPublicCustomer),
    nextCursor: rows.length > limit ? encodePaginationCursor({ sortValue: lastRow.sort_value, id: lastRow.id }) : null,
  }
}

export async function getCustomerForBusiness({ businessId, customerId }) {
  const row = await findCustomerProfile(pool, { businessId, customerId })
  if (!row) {
    throw new NotFoundError('Customer not found.')
  }
  return toPublicCustomer(row)
}
