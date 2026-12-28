// SQL for onboarding_state (#241). The executor is either the pool or a transaction client.

// Every step from the business's own data, in one query. Sign-up already saves empty AI settings, so only a written
// brand voice counts. No row in onboarding_state means nothing happened yet.
export async function findOnboarding(databaseExecutor, businessId) {
  const result = await databaseExecutor.query(
    `SELECT
       EXISTS (SELECT 1 FROM business_ai_settings WHERE business_id = $1 AND btrim(brand_voice_guidelines) <> '') AS has_brand_voice,
       EXISTS (SELECT 1 FROM business_rules WHERE business_id = $1) AS has_rule,
       EXISTS (SELECT 1 FROM knowledge_articles WHERE business_id = $1) AS has_article,
       (SELECT count(*) > 1 FROM users WHERE business_id = $1 AND deactivated_at IS NULL) AS has_teammate,
       state.widget_first_seen_at, state.widget_last_seen_at, state.widget_origin, state.checklist_dismissed_at
     FROM (SELECT 1) AS one_row
     LEFT JOIN onboarding_state AS state ON state.business_id = $1`,
    [businessId],
  )
  return result.rows[0]
}

// Whether the widget was already seen in the last minimumAgeMinutes, on any website.
export async function isWidgetRecentlySeen(databaseExecutor, { businessId, minimumAgeMinutes }) {
  const result = await databaseExecutor.query(
    `SELECT 1 FROM onboarding_state
     WHERE business_id = $1 AND widget_last_seen_at > now() - make_interval(mins => $2)`,
    [businessId, minimumAgeMinutes],
  )
  return result.rowCount > 0
}

export async function markWidgetSeen(databaseExecutor, { businessId, origin }) {
  await databaseExecutor.query(
    `INSERT INTO onboarding_state (business_id, widget_first_seen_at, widget_last_seen_at, widget_origin)
     VALUES ($1, now(), now(), $2)
     ON CONFLICT (business_id) DO UPDATE SET
       widget_first_seen_at = COALESCE(onboarding_state.widget_first_seen_at, now()),
       widget_last_seen_at = now(),
       widget_origin = COALESCE(EXCLUDED.widget_origin, onboarding_state.widget_origin)`,
    [businessId, origin],
  )
}

export async function saveChecklistDismissal(databaseExecutor, { businessId, isDismissed }) {
  await databaseExecutor.query(
    `INSERT INTO onboarding_state (business_id, checklist_dismissed_at)
     VALUES ($1, CASE WHEN $2::boolean THEN now() END)
     ON CONFLICT (business_id) DO UPDATE SET checklist_dismissed_at = EXCLUDED.checklist_dismissed_at`,
    [businessId, isDismissed],
  )
}
