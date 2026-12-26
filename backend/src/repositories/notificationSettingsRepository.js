// What a staff member wants to be told (#224), kept on their users row. The executor is either the pool or a transaction
// client.
const COLUMN_BY_SETTING = {
  newConversations: 'notify_new_conversations',
  needsPerson: 'notify_needs_person',
  assignments: 'notify_assignments',
  escalationEmails: 'notify_by_email',
}
// How a setting is read when that is not simply its column: until someone chooses, owners and admins get the emails.
const READ_SQL_BY_SETTING = { escalationEmails: `COALESCE(notify_by_email, role IN ('owner', 'admin'))` }
export const NOTIFICATION_SETTING_NAMES = Object.freeze(Object.keys(COLUMN_BY_SETTING))
const SETTINGS_SQL = NOTIFICATION_SETTING_NAMES.map(
  (name) => `${READ_SQL_BY_SETTING[name] ?? COLUMN_BY_SETTING[name]} AS "${name}"`,
).join(', ')

export async function findNotificationSettings(databaseExecutor, { businessId, userId }) {
  const result = await databaseExecutor.query(`SELECT ${SETTINGS_SQL} FROM users WHERE id = $1 AND business_id = $2`, [userId, businessId])
  return result.rows[0] ?? null
}

// changes: some of the settings. The others stay. Column names come only from the list above.
export async function updateNotificationSettings(databaseExecutor, { businessId, userId, changes }) {
  const names = NOTIFICATION_SETTING_NAMES.filter((name) => changes[name] !== undefined)
  const assignments = names.map((name, index) => `${COLUMN_BY_SETTING[name]} = $${index + 3}`).join(', ')
  const result = await databaseExecutor.query(
    `UPDATE users SET ${assignments} WHERE id = $1 AND business_id = $2 RETURNING ${SETTINGS_SQL}`,
    [userId, businessId, ...names.map((name) => changes[name])],
  )
  return result.rows[0] ?? null
}
