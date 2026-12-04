// SQL for business_ai_settings and business_config_versions (#40). The executor is the pool or a transaction
// client. Every query filters by business_id.

const SETTINGS_COLUMNS = `brand_voice_guidelines, ai_instructions, escalation_rules, default_mode,
  copilot_bypass_policy, model_tier, hand_back_policy, updated_at`
const VERSION_COLUMNS = `business_config_versions.id, business_config_versions.business_id,
  business_config_versions.version_number, business_config_versions.snapshot,
  business_config_versions.created_by_user_id, business_config_versions.created_at`

export async function findAiSettingsForBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT ${SETTINGS_COLUMNS} FROM business_ai_settings WHERE business_id = $1`,
    [businessId],
  )
  return result.rows[0] ?? null
}

// Creates the settings row or replaces every field of it. handBackPolicy is optional (added in #43, so older
// clients do not send it): when it is missing the stored value is kept, or the column default on a new row.
export async function upsertAiSettings(databaseExecutor, { businessId, settings }) {
  const result = await databaseExecutor.query(
    `INSERT INTO business_ai_settings
       (business_id, brand_voice_guidelines, ai_instructions, escalation_rules, default_mode,
        copilot_bypass_policy, model_tier, hand_back_policy)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, COALESCE($8::text, 'all_staff'))
     ON CONFLICT (business_id) DO UPDATE
       SET brand_voice_guidelines = EXCLUDED.brand_voice_guidelines,
           ai_instructions = EXCLUDED.ai_instructions,
           escalation_rules = EXCLUDED.escalation_rules,
           default_mode = EXCLUDED.default_mode,
           copilot_bypass_policy = EXCLUDED.copilot_bypass_policy,
           model_tier = EXCLUDED.model_tier,
           hand_back_policy = COALESCE($8::text, business_ai_settings.hand_back_policy),
           updated_at = now()
     RETURNING ${SETTINGS_COLUMNS}`,
    [
      businessId,
      settings.brandVoiceGuidelines,
      settings.aiInstructions,
      JSON.stringify(settings.escalationRules),
      settings.defaultMode,
      settings.copilotBypassPolicy,
      settings.modelTier,
      settings.handBackPolicy ?? null,
    ],
  )
  return result.rows[0]
}

// Locks the business row, so two saves of its configuration run one after the other and version numbers
// never collide. Returns false when the business does not exist.
export async function lockBusinessForConfigChange(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(`SELECT id FROM businesses WHERE id = $1 FOR UPDATE`, [businessId])
  return result.rowCount > 0
}

export async function insertConfigVersion(databaseExecutor, { businessId, snapshot, createdByUserId }) {
  const result = await databaseExecutor.query(
    `INSERT INTO business_config_versions (business_id, version_number, snapshot, created_by_user_id)
     VALUES (
       $1,
       (SELECT COALESCE(MAX(version_number), 0) + 1 FROM business_config_versions WHERE business_id = $1),
       $2::jsonb,
       $3
     )
     RETURNING id, business_id, version_number, snapshot, created_by_user_id, created_at`,
    [businessId, JSON.stringify(snapshot), createdByUserId],
  )
  return result.rows[0]
}

export async function setActiveConfigVersion(databaseExecutor, { businessId, configVersionId }) {
  await databaseExecutor.query(
    `UPDATE businesses SET active_config_version_id = $2, updated_at = now() WHERE id = $1`,
    [businessId, configVersionId],
  )
}

export async function findConfigVersionForBusiness(databaseExecutor, { businessId, configVersionId }) {
  const result = await databaseExecutor.query(
    `SELECT ${VERSION_COLUMNS}
     FROM business_config_versions
     WHERE business_id = $1 AND id = $2`,
    [businessId, configVersionId],
  )
  return result.rows[0] ?? null
}

export async function findActiveConfigVersionForBusiness(databaseExecutor, { businessId }) {
  const result = await databaseExecutor.query(
    `SELECT ${VERSION_COLUMNS}
     FROM businesses
     JOIN business_config_versions
       ON business_config_versions.business_id = businesses.id
      AND business_config_versions.id = businesses.active_config_version_id
     WHERE businesses.id = $1`,
    [businessId],
  )
  return result.rows[0] ?? null
}

// Newest first. isActive marks the version the business uses now.
export async function findConfigVersionsForBusiness(databaseExecutor, { businessId, limit }) {
  const result = await databaseExecutor.query(
    `SELECT ${VERSION_COLUMNS},
            (business_config_versions.id = businesses.active_config_version_id) AS is_active
     FROM business_config_versions
     JOIN businesses ON businesses.id = business_config_versions.business_id
     WHERE business_config_versions.business_id = $1
     ORDER BY business_config_versions.version_number DESC
     LIMIT $2`,
    [businessId, limit],
  )
  return result.rows
}
