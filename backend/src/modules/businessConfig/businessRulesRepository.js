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

// Makes the rules of a business exactly the given list (#234): other rules are deleted, a rule that still exists is
// updated, and a deleted one comes back with its old id. A rule that is already the same is not touched.
// Rules that come back keep the order of the list, after the rules that were still there.
export async function replaceRulesForBusiness(databaseExecutor, { businessId, rules }) {
  await databaseExecutor.query(`DELETE FROM business_rules WHERE business_id = $1 AND NOT (id = ANY ($2::uuid[]))`, [
    businessId,
    rules.map((rule) => rule.id),
  ])
  await databaseExecutor.query(
    `INSERT INTO business_rules (id, business_id, title, description, severity, is_enabled, created_at)
     SELECT (rule->>'id')::uuid, $1, rule->>'title', rule->>'description', rule->>'severity',
            (rule->>'isEnabled')::boolean, now() + position * interval '1 microsecond'
     FROM jsonb_array_elements($2::jsonb) WITH ORDINALITY AS listed (rule, position)
     ON CONFLICT (id) DO UPDATE
       SET title = EXCLUDED.title,
           description = EXCLUDED.description,
           severity = EXCLUDED.severity,
           is_enabled = EXCLUDED.is_enabled,
           updated_at = now()
       WHERE business_rules.business_id = EXCLUDED.business_id
         AND (business_rules.title, business_rules.description, business_rules.severity, business_rules.is_enabled)
             IS DISTINCT FROM (EXCLUDED.title, EXCLUDED.description, EXCLUDED.severity, EXCLUDED.is_enabled)`,
    [businessId, JSON.stringify(rules)],
  )
}
