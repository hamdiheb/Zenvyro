import { createHash, randomBytes } from 'node:crypto'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { deleteApiKey, findApiKeyByHash, findApiKeysForBusiness, insertApiKey, touchApiKey } from '../repositories/apiKeysRepository.js'
import { ConflictError, NotFoundError } from '../shared/errors.js'
import { API_KEYS_MAXIMUM_COUNT } from '../utils/integrationValues.js'
import { recordAuditEvent } from './auditLogService.js'

// Keys for the public API of a workspace (#240). A key is 32 random bytes, so a plain SHA-256 is enough to store it: there
// is nothing to guess, unlike with a password.
const KEY_PREFIX = 'zvk_'
const KEY_BYTES = 32
const KEY_PATTERN = /^zvk_[A-Za-z0-9_-]{43}$/
const SHOWN_START_LENGTH = 10
// "Last used" is written at most this often, so most requests write nothing.
const LAST_USED_REFRESH_MILLISECONDS = 5 * 60_000

const hashKey = (key) => createHash('sha256').update(key).digest('hex')

const toPublicApiKey = (row) => ({
  id: row.id,
  name: row.name,
  keyStart: row.key_start,
  scopes: row.scopes,
  createdByName: row.created_by_name,
  lastUsedAt: row.last_used_at,
  createdAt: row.created_at,
})

export async function listApiKeys({ businessId }) {
  return (await findApiKeysForBusiness(pool, { businessId })).map(toPublicApiKey)
}

// Returns { apiKey, key }. The key itself is returned here and nowhere else.
export async function createApiKey({ businessId, user, name, scopes }) {
  const key = `${KEY_PREFIX}${randomBytes(KEY_BYTES).toString('base64url')}`
  const row = await runInTransaction(async (client) => {
    const inserted = await insertApiKey(client, {
      businessId,
      name,
      keyHash: hashKey(key),
      keyStart: key.slice(0, SHOWN_START_LENGTH),
      scopes,
      userId: user.id,
      maximumCount: API_KEYS_MAXIMUM_COUNT,
    })
    if (!inserted) {
      throw new ConflictError(`A workspace can have ${API_KEYS_MAXIMUM_COUNT} keys. Delete one first.`)
    }
    await recordAuditEvent(client, {
      businessId,
      actorUserId: user.id,
      action: 'integration.api_key_created',
      targetType: 'business',
      targetId: businessId,
      details: { apiKeyId: inserted.id, scopes },
    })
    return inserted
  })
  return { apiKey: { ...toPublicApiKey(row), createdByName: user.name }, key }
}

export async function revokeApiKey({ businessId, actorUserId, apiKeyId }) {
  await runInTransaction(async (client) => {
    if ((await deleteApiKey(client, { businessId, apiKeyId })) === null) {
      throw new NotFoundError('API key not found.')
    }
    await recordAuditEvent(client, {
      businessId,
      actorUserId,
      action: 'integration.api_key_deleted',
      targetType: 'business',
      targetId: businessId,
      details: { apiKeyId },
    })
  })
}

// { id, businessId, scopes } of a live key, or null.
export async function findApiKeyForSecret(key) {
  if (!KEY_PATTERN.test(key)) {
    return null
  }
  const row = await findApiKeyByHash(pool, { keyHash: hashKey(key) })
  if (!row) {
    return null
  }
  if (!row.last_used_at || Date.now() - new Date(row.last_used_at).getTime() > LAST_USED_REFRESH_MILLISECONDS) {
    await touchApiKey(pool, { businessId: row.business_id, apiKeyId: row.id })
  }
  return { id: row.id, businessId: row.business_id, scopes: row.scopes }
}
