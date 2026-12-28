import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { recordAuditEvent } from './auditLogService.js'
import { NotFoundError } from '../shared/errors.js'
import { createWidgetKey } from '../utils/widgetKeys.js'
import {
  findBusinessProfile,
  rotateBusinessWidgetKey,
  updateBusinessSettings,
} from '../repositories/businessesRepository.js'
import { BUSINESS_NOT_FOUND_MESSAGE } from '../shared/messages.js'

// How long the old key keeps working after a rotation, so the business can update its website (#202).
export const WIDGET_KEY_GRACE_SECONDS = 7 * 24 * 60 * 60

// The public shape of the caller's business (#199, #202). The widget key is public by design (it is in the
// embed code on the business's website), but only owners and admins reach this.
function toPublicBusiness(businessRow) {
  return {
    id: businessRow.id,
    name: businessRow.name,
    slug: businessRow.slug,
    widgetKey: businessRow.widget_key,
    allowedWidgetOrigins: businessRow.allowed_widget_origins,
    privacyNoticeUrl: businessRow.privacy_notice_url,
    previousWidgetKeyExpiresAt: businessRow.previous_widget_key_expires_at,
    // False until the owner confirms their email (#205): the widget and AI mode stay off until then.
    isOwnerEmailVerified: businessRow.is_owner_email_verified,
  }
}

function requireBusinessRow(businessRow) {
  if (!businessRow) {
    throw new NotFoundError(BUSINESS_NOT_FOUND_MESSAGE)
  }
  return toPublicBusiness(businessRow)
}

export async function getBusinessProfile({ businessId }) {
  return requireBusinessRow(await findBusinessProfile(pool, businessId))
}

// Changes the name, the allowed widget origins and/or the privacy notice. A field left out stays as it is.
const isGiven = (value) => value !== null && value !== undefined

// The audit event names the fields that were sent, never their values (#211).
export async function updateBusinessProfile({ businessId, actorUserId, name, allowedWidgetOrigins, privacyNoticeUrl }) {
  const changedFields = [
    isGiven(name) && 'name',
    isGiven(allowedWidgetOrigins) && 'allowedWidgetOrigins',
    privacyNoticeUrl !== undefined && 'privacyNoticeUrl',
  ].filter(Boolean)
  return requireBusinessRow(
    await runInTransaction(async (client) => {
      const row = await updateBusinessSettings(client, { businessId, name, allowedWidgetOrigins, privacyNoticeUrl })
      await recordAuditEvent(client, {
        businessId,
        actorUserId,
        action: 'business.updated',
        targetType: 'business',
        targetId: businessId,
        details: { fields: changedFields },
      })
      return row
    }),
  )
}

// Gives the business a new widget key. The old one keeps working for WIDGET_KEY_GRACE_SECONDS.
export async function rotateWidgetKey({ businessId, actorUserId }) {
  return requireBusinessRow(
    await runInTransaction(async (client) => {
      const row = await rotateBusinessWidgetKey(client, {
        businessId,
        newWidgetKey: createWidgetKey(),
        graceSeconds: WIDGET_KEY_GRACE_SECONDS,
      })
      await recordAuditEvent(client, {
        businessId,
        actorUserId,
        action: 'business.widget_key_rotated',
        targetType: 'business',
        targetId: businessId,
      })
      return row
    }),
  )
}
