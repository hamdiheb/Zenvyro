// SQL for business_rules (#40). Every query filters by business_id, so a rule id from another business
// matches nothing.
const RULE_COLUMNS = `id, title, description, severity, is_enabled, created_at, updated_at`

export async function findRulesForBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT ${RULE_COLUMNS} FROM business_rules WHERE business_id = $1 ORDER BY created_at, id`,
    [businessId],
  )
  return result.rows
}

export async function findRuleForBusiness(databaseExecutor, { businessId, ruleId }) {
  const result = await databaseExecutor.query(
    `SELECT ${RULE_COLUMNS} FROM business_rules WHERE business_id = $1 AND id = $2`,
    [businessId, ruleId],
  )
  return result.rows[0] ?? null
}

export async function insertRule(databaseExecutor, { businessId, title, description, severity, isEnabled }) {
  const result = await databaseExecutor.query(
    `INSERT INTO business_rules (business_id, title, description, severity, is_enabled)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING ${RULE_COLUMNS}`,
    [businessId, title, description, severity, isEnabled],
  )
  return result.rows[0]
}

// Only the fields present in changes are updated. Returns null when the rule is not in this business.
export async function updateRule(databaseExecutor, { businessId, ruleId, changes }) {
  const result = await databaseExecutor.query(
    `UPDATE business_rules
     SET title = COALESCE($3::text, title),
         description = COALESCE($4::text, description),
         severity = COALESCE($5::text, severity),
         is_enabled = COALESCE($6::boolean, is_enabled),
         updated_at = now()
     WHERE business_id = $1 AND id = $2
     RETURNING ${RULE_COLUMNS}`,
    [
      businessId,
      ruleId,
      changes.title ?? null,
      changes.description ?? null,
      changes.severity ?? null,
      changes.isEnabled ?? null,
    ],
  )
  return result.rows[0] ?? null
}

export async function deleteRule(databaseExecutor, { businessId, ruleId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM business_rules WHERE business_id = $1 AND id = $2`,
    [businessId, ruleId],
  )
  return result.rowCount > 0
}
