// SQL for the businesses table. The executor is either the pool or a transaction client.

// The business as its owners and admins see it in the workspace settings (#199, #202). The previous widget key
// itself is never returned, only until when it still works.
const BUSINESS_PROFILE_COLUMNS_SQL = `id, name, slug, widget_key, allowed_widget_origins, privacy_notice_url,
  CASE WHEN previous_widget_key_expires_at > now() THEN previous_widget_key_expires_at END
    AS previous_widget_key_expires_at,
  NOT EXISTS (
         SELECT 1 FROM users
         WHERE users.business_id = businesses.id AND users.role = 'owner' AND users.email_verified_at IS NULL
       ) AS is_owner_email_verified`

export async function insertBusiness(databaseExecutor, { name, slug, widgetKey }) {
  const result = await databaseExecutor.query(
    `INSERT INTO businesses (name, slug, widget_key)
     VALUES ($1, $2, $3)
     RETURNING id, name, slug, widget_key, created_at`,
    [name, slug, widgetKey],
  )
  return result.rows[0]
}

export async function findBusinessById(databaseExecutor, businessId) {
  const result = await databaseExecutor.query(
    `SELECT id, name, slug, deletion_due_at FROM businesses WHERE id = $1`,
    [businessId],
  )
  return result.rows[0] ?? null
}

// Looks up the business that owns a widget key. The widget key is public (it is in the embed code).
// The key before the last rotation still matches until its grace period ends (#202).
export async function findBusinessByWidgetKey(databaseExecutor, { widgetKey }) {
  const result = await databaseExecutor.query(
    `SELECT id, name, slug, widget_key, allowed_widget_origins, privacy_notice_url, deletion_due_at,
       NOT EXISTS (
         SELECT 1 FROM users
         WHERE users.business_id = businesses.id AND users.role = 'owner' AND users.email_verified_at IS NULL
       ) AS is_owner_email_verified
     FROM businesses
     WHERE widget_key = $1
        OR (previous_widget_key = $1 AND previous_widget_key_expires_at > now())`,
    [widgetKey],
  )
  return result.rows[0] ?? null
}

// The business as its owners and admins see it in the workspace settings (#199), widget key included.
export async function findBusinessProfile(databaseExecutor, businessId) {
  const result = await databaseExecutor.query(
    `SELECT ${BUSINESS_PROFILE_COLUMNS_SQL} FROM businesses WHERE id = $1`,
    [businessId],
  )
  return result.rows[0] ?? null
}

// Changes the name, the allowed widget origins and/or the privacy notice. A null name or list leaves that field as it is;
// the privacy notice stays when it is undefined, and null removes it (#209).
// The slug and the widget key stay, so installed widgets keep working.
export async function updateBusinessSettings(
  databaseExecutor,
  { businessId, name = null, allowedWidgetOrigins = null, privacyNoticeUrl },
) {
  const result = await databaseExecutor.query(
    `UPDATE businesses
     SET name = COALESCE($2, name),
         allowed_widget_origins = COALESCE($3::text[], allowed_widget_origins),
         privacy_notice_url = CASE WHEN $4::boolean THEN $5::text ELSE privacy_notice_url END,
         updated_at = now()
     WHERE id = $1
     RETURNING ${BUSINESS_PROFILE_COLUMNS_SQL}`,
    [businessId, name, allowedWidgetOrigins, privacyNoticeUrl !== undefined, privacyNoticeUrl ?? null],
  )
  return result.rows[0] ?? null
}

// Replaces the widget key (#202). The old key keeps working for graceSeconds; an older previous key is dropped.
export async function rotateBusinessWidgetKey(databaseExecutor, { businessId, newWidgetKey, graceSeconds }) {
  const result = await databaseExecutor.query(
    `UPDATE businesses
     SET previous_widget_key = widget_key,
         previous_widget_key_expires_at = now() + make_interval(secs => $3),
         widget_key = $2,
         updated_at = now()
     WHERE id = $1
     RETURNING ${BUSINESS_PROFILE_COLUMNS_SQL}`,
    [businessId, newWidgetKey, graceSeconds],
  )
  return result.rows[0] ?? null
}
