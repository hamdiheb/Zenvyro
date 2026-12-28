import { Router } from 'express'
import { validateStartWidgetSessionMiddleware } from '../middleware/validateStartWidgetSessionMiddleware.js'
import { requireWidgetSessionMiddleware } from '../middleware/requireWidgetSessionMiddleware.js'
import { validateMessagesAfterSequenceMiddleware } from '../middleware/validateMessagesAfterSequenceMiddleware.js'
import { validatePostMessageMiddleware } from '../middleware/validatePostMessageMiddleware.js'
import { validateWidgetRatingMiddleware } from '../middleware/validateWidgetRatingMiddleware.js'
import { validateHelpArticlesMiddleware, validateWidgetSettingsMiddleware } from '../middleware/validateWidgetSettingsMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import { createWidgetController } from '../controllers/widgetController.js'
import { rateLimit, RATE_LIMIT_RULES } from '../rateLimiting/rateLimitMiddleware.js'

// Mounted at /api/widget in app.js. Visitors authenticate with a widget session token
// (Authorization: Bearer), never with the staff cookie.
export function createWidgetRoutes({ realtimePublisher }) {
  const widgetRoutes = Router()
  const controller = createWidgetController({ realtimePublisher })

  widgetRoutes.get('/settings', rateLimit(RATE_LIMIT_RULES.getWidgetSettings), validateWidgetSettingsMiddleware, controller.getWidgetSettings)
  widgetRoutes.get('/help-articles', rateLimit(RATE_LIMIT_RULES.readHelpArticles), validateHelpArticlesMiddleware, controller.listHelpArticles)
  widgetRoutes.get(
    '/help-articles/:articleId',
    rateLimit(RATE_LIMIT_RULES.readHelpArticles),
    validateUuidParamMiddleware('articleId', 'Article not found.'),
    validateWidgetSettingsMiddleware,
    controller.getHelpArticle,
  )
  widgetRoutes.post('/sessions', rateLimit(RATE_LIMIT_RULES.startWidgetSession), validateStartWidgetSessionMiddleware, controller.startWidgetSession)
  widgetRoutes.get('/session', requireWidgetSessionMiddleware, controller.getWidgetSession)
  widgetRoutes.get(
    '/messages',
    requireWidgetSessionMiddleware,
    validateMessagesAfterSequenceMiddleware,
    controller.listWidgetMessages,
  )
  widgetRoutes.post(
    '/messages',
    requireWidgetSessionMiddleware,
    rateLimit(RATE_LIMIT_RULES.postWidgetMessage),
    validatePostMessageMiddleware,
    controller.postWidgetMessage,
  )
  widgetRoutes.post(
    '/rating',
    requireWidgetSessionMiddleware,
    rateLimit(RATE_LIMIT_RULES.rateWidgetConversation),
    validateWidgetRatingMiddleware,
    controller.rateWidgetConversation,
  )

  return widgetRoutes
}
