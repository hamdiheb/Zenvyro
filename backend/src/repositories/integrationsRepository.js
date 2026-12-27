// SQL for business_integrations (#218). The executor is either the pool or a transaction client.

export async function findIntegration(databaseExecutor, { businessId, provider }) {
  const result = await databaseExecutor.query(
    `SELECT provider, shop_domain, encrypted_token, created_at, updated_at
     FROM business_integrations WHERE business_id = $1 AND provider = $2`,
    [businessId, provider],
  )
  return result.rows[0] ?? null
}

// The connection of the business to any provider, or null.
export async function findAnyIntegration(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT provider, shop_domain, encrypted_token, created_at, updated_at
     FROM business_integrations WHERE business_id = $1 ORDER BY updated_at DESC LIMIT 1`,
    [businessId],
  )
  return result.rows[0] ?? null
}

export async function saveIntegration(databaseExecutor, { businessId, provider, shopDomain, encryptedToken }) {
  const result = await databaseExecutor.query(
    `INSERT INTO business_integrations (business_id, provider, shop_domain, encrypted_token) VALUES ($1, $2, $3, $4)
     ON CONFLICT (business_id, provider) DO UPDATE
       SET shop_domain = EXCLUDED.shop_domain, encrypted_token = EXCLUDED.encrypted_token, updated_at = now()
     RETURNING created_at, updated_at, (xmax <> 0) AS is_replacement`,
    [businessId, provider, shopDomain, encryptedToken],
  )
  return result.rows[0]
}

export async function deleteIntegration(databaseExecutor, { businessId, provider }) {
  const result = await databaseExecutor.query(
    `DELETE FROM business_integrations WHERE business_id = $1 AND provider = $2`,
    [businessId, provider],
  )
  return result.rowCount > 0
}
