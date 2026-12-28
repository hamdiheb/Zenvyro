import { pool } from '../db/databasePool.js'
import { logger } from '../observability/logger.js'
import {
  findOnboarding,
  isWidgetRecentlySeen,
  markWidgetSeen,
  saveChecklistDismissal,
} from '../repositories/onboardingRepository.js'
import { normalizeWidgetOrigin } from '../utils/widgetOrigins.js'

// A busy website loads the widget many times a minute: one write an hour is enough to know that it is there.
const WIDGET_SEEN_REFRESH_MINUTES = 60
const LOCAL_HOST_NAMES = new Set(['localhost', '127.0.0.1', '[::1]'])

// The setup checklist (#241): which steps are done, and whether a manager dismissed it for the whole team.
export async function getOnboarding({ businessId }) {
  const row = await findOnboarding(pool, businessId)
  return {
    steps: {
      brandVoice: row.has_brand_voice,
      rule: row.has_rule,
      article: row.has_article,
      widget: row.widget_first_seen_at !== null,
      teammate: row.has_teammate,
    },
    widget: { firstSeenAt: row.widget_first_seen_at, lastSeenAt: row.widget_last_seen_at, origin: row.widget_origin },
    isDismissed: row.checklist_dismissed_at !== null,
  }
}

export async function setChecklistDismissed({ businessId, isDismissed }) {
  await saveChecklistDismissal(pool, { businessId, isDismissed })
  return getOnboarding({ businessId })
}

// The install ping: the widget asks for its settings on every page that has it.
//   embedOrigin  null when the chat was opened directly (the test chat), '' when the website could not be read.
// A developer's own computer is not an install. A failure here never stops the chat.
export async function recordWidgetSeen({ businessId, embedOrigin }) {
  if (embedOrigin === null) {
    return
  }
  const origin = normalizeWidgetOrigin(embedOrigin)
  if (origin && LOCAL_HOST_NAMES.has(new URL(origin).hostname)) {
    return
  }
  try {
    if (!(await isWidgetRecentlySeen(pool, { businessId, minimumAgeMinutes: WIDGET_SEEN_REFRESH_MINUTES }))) {
      await markWidgetSeen(pool, { businessId, origin })
    }
  } catch (error) {
    logger.warn('The widget install could not be recorded:', error.message)
  }
}
