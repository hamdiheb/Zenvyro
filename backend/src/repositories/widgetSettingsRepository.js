// SQL for widget_settings (#208). The executor is either the pool or a transaction client.
const COLUMNS_SQL = `brand_color, position, greeting, launcher_text, reply_time_text, require_name, require_email,
  offline_message, timezone, business_hours, show_online_status, email_replies, show_help_center`

export async function findWidgetSettings(databaseExecutor, businessId) {
  const result = await databaseExecutor.query(`SELECT ${COLUMNS_SQL} FROM widget_settings WHERE business_id = $1`, [businessId])
  return result.rows[0] ?? null
}

// emailReplies and showHelpCenter (#228) are optional, so an older page does not send them: null keeps the stored value.
export async function saveWidgetSettings(databaseExecutor, { businessId, settings }) {
  const result = await databaseExecutor.query(
    `INSERT INTO widget_settings (business_id, brand_color, position, greeting, launcher_text, reply_time_text, require_name,
       require_email, offline_message, timezone, business_hours, show_online_status, email_replies, show_help_center)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, COALESCE($13::boolean, false), COALESCE($14::boolean, false))
     ON CONFLICT (business_id) DO UPDATE SET
       brand_color = EXCLUDED.brand_color, position = EXCLUDED.position, greeting = EXCLUDED.greeting,
       launcher_text = EXCLUDED.launcher_text, reply_time_text = EXCLUDED.reply_time_text,
       require_name = EXCLUDED.require_name, require_email = EXCLUDED.require_email,
       offline_message = EXCLUDED.offline_message, timezone = EXCLUDED.timezone,
       business_hours = EXCLUDED.business_hours, show_online_status = EXCLUDED.show_online_status,
       email_replies = COALESCE($13::boolean, widget_settings.email_replies),
       show_help_center = COALESCE($14::boolean, widget_settings.show_help_center), updated_at = now()
     RETURNING ${COLUMNS_SQL}`,
    [
      businessId,
      settings.brandColor,
      settings.position,
      settings.greeting,
      settings.launcherText,
      settings.replyTimeText,
      settings.requireName,
      settings.requireEmail,
      settings.offlineMessage,
      settings.timezone,
      settings.businessHours,
      settings.showOnlineStatus,
      settings.emailReplies,
      settings.showHelpCenter,
    ],
  )
  return result.rows[0]
}

// Whether a staff member of the business has used the app recently: the sign of someone who can answer now.
export async function hasRecentlyActiveStaff(databaseExecutor, { businessId, withinMinutes }) {
  const result = await databaseExecutor.query(
    `SELECT 1 FROM sessions
     JOIN users ON users.id = sessions.user_id
     WHERE users.business_id = $1 AND users.deactivated_at IS NULL
       AND sessions.expires_at > now() AND sessions.last_seen_at > now() - make_interval(mins => $2)
     LIMIT 1`,
    [businessId, withinMinutes],
  )
  return result.rowCount > 0
}
