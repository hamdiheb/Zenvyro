// SQL for api_keys (#240). The key itself is never stored, only its hash.
const KEY_COLUMNS_SQL = `api_keys.id, api_keys.name, api_keys.key_start, api_keys.scopes, api_keys.last_used_at, api_keys.created_at`

export async function findApiKeysForBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT ${KEY_COLUMNS_SQL}, users.name AS created_by_name
     FROM api_keys
     LEFT JOIN users ON users.business_id = api_keys.business_id AND users.id = api_keys.created_by_user_id
     WHERE api_keys.business_id = $1
     ORDER BY api_keys.created_at, api_keys.id`,
    [businessId],
  )
  return result.rows
}

// Returns the row, or undefined when the business has maximumCount keys already.
export async function insertApiKey(databaseExecutor, { businessId, name, keyHash, keyStart, scopes, userId, maximumCount }) {
  const result = await databaseExecutor.query(
    `INSERT INTO api_keys (business_id, name, key_hash, key_start, scopes, created_by_user_id)
     SELECT $1, $2, $3, $4, $5, $6
     WHERE (SELECT count(*) FROM api_keys WHERE business_id = $1) < $7
     RETURNING ${KEY_COLUMNS_SQL}, NULL AS created_by_name`,
    [businessId, name, keyHash, keyStart, scopes, userId, maximumCount],
  )
  return result.rows[0]
}

// Returns the deleted key's name, or null. The key stops working at once.
export async function deleteApiKey(databaseExecutor, { businessId, apiKeyId }) {
  const result = await databaseExecutor.query('DELETE FROM api_keys WHERE business_id = $1 AND id = $2 RETURNING name', [businessId, apiKeyId])
  return result.rows[0]?.name ?? null
}

// The one lookup without a business: the hash of a secret key says which business is asking.
export async function findApiKeyByHash(databaseExecutor, { keyHash }) {
  const result = await databaseExecutor.query('SELECT id, business_id, scopes, last_used_at FROM api_keys WHERE key_hash = $1', [keyHash])
  return result.rows[0] ?? null
}

export async function touchApiKey(databaseExecutor, { businessId, apiKeyId }) {
  await databaseExecutor.query('UPDATE api_keys SET last_used_at = now() WHERE business_id = $1 AND id = $2', [businessId, apiKeyId])
}
