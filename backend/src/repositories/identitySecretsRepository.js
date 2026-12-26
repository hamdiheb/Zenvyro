// SQL for business_identity_secrets (#217). The secret is read only to check signatures, and is shown to the
// business once, when it is made. The executor is either the pool or a transaction client.

export async function findIdentitySecret(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT secret, created_at, rotated_at FROM business_identity_secrets WHERE business_id = $1`,
    [businessId],
  )
  return result.rows[0] ?? null
}

// Creates the secret, or replaces it (rotated_at is set then). Returns whether it replaced one.
export async function saveIdentitySecret(databaseExecutor, { businessId, secret }) {
  const result = await databaseExecutor.query(
    `INSERT INTO business_identity_secrets (business_id, secret) VALUES ($1, $2)
     ON CONFLICT (business_id) DO UPDATE SET secret = EXCLUDED.secret, rotated_at = now()
     RETURNING created_at, rotated_at, (xmax <> 0) AS is_replacement`,
    [businessId, secret],
  )
  return result.rows[0]
}

export async function deleteIdentitySecret(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(`DELETE FROM business_identity_secrets WHERE business_id = $1`, [businessId])
  return result.rowCount > 0
}
