import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { isEmailDeliveryEnabled } from '../email/emailTransport.js'
import { recordAuditEvent } from './auditLogService.js'
import { findWidgetSettings, hasRecentlyActiveStaff, saveWidgetSettings } from '../repositories/widgetSettingsRepository.js'
import { isWithinBusinessHours } from '../utils/businessHours.js'

// Someone counts as available when they used the app in the last 30 minutes, and the business hours (if any) are open.
const ACTIVE_STAFF_MINUTES = 30

export const DEFAULT_WIDGET_SETTINGS = Object.freeze({
  brandColor: null,
  position: 'right',
  greeting: null,
  launcherText: null,
  replyTimeText: null,
  requireName: false,
  requireEmail: false,
  offlineMessage: null,
  timezone: 'UTC',
  businessHours: null,
  showOnlineStatus: true,
  emailReplies: false,
  showHelpCenter: false,
})

function toSettings(row) {
  if (!row) {
    return { ...DEFAULT_WIDGET_SETTINGS }
  }
  return {
    brandColor: row.brand_color,
    position: row.position,
    greeting: row.greeting,
    launcherText: row.launcher_text,
    replyTimeText: row.reply_time_text,
    requireName: row.require_name,
    requireEmail: row.require_email,
    offlineMessage: row.offline_message,
    timezone: row.timezone,
    businessHours: row.business_hours,
    showOnlineStatus: row.show_online_status,
    emailReplies: row.email_replies,
    showHelpCenter: row.show_help_center,
  }
}

// What the owners and admins edit.
export async function readWidgetSettings({ businessId }) {
  return toSettings(await findWidgetSettings(pool, businessId))
}

export async function updateWidgetSettings({ businessId, actorUserId, settings }) {
  return toSettings(
    await runInTransaction(async (client) => {
      const row = await saveWidgetSettings(client, { businessId, settings })
      await recordAuditEvent(client, {
        businessId,
        actorUserId,
        action: 'widget.settings_changed',
        targetType: 'widget',
        targetId: businessId,
      })
      return row
    }),
  )
}

// What the widget itself gets: no hours or time zone, only whether the team can answer now (#208).
export async function readPublicWidgetConfiguration({ businessId }) {
  const settings = await readWidgetSettings({ businessId })
  const isOnline =
    isWithinBusinessHours(settings.businessHours, settings.timezone) &&
    (await hasRecentlyActiveStaff(pool, { businessId, withinMinutes: ACTIVE_STAFF_MINUTES }))
  return {
    brandColor: settings.brandColor,
    position: settings.position,
    greeting: settings.greeting,
    launcherText: settings.launcherText,
    // The reply time is promised only while the team is there.
    replyTimeText: isOnline ? settings.replyTimeText : null,
    requireName: settings.requireName,
    requireEmail: settings.requireEmail,
    offlineMessage: isOnline ? null : settings.offlineMessage,
    showOnlineStatus: settings.showOnlineStatus,
    // The form says that a reply may come by email (#228).
    emailReplies: settings.emailReplies && isEmailDeliveryEnabled(),
    showHelpCenter: settings.showHelpCenter,
    isOnline,
  }
}
