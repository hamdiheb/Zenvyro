import { Router } from 'express'
import { validateStartWidgetSessionMiddleware } from '../middleware/validateStartWidgetSessionMiddleware.js'
import { requireWidgetSessionMiddleware } from '../middleware/requireWidgetSessionMiddleware.js'
import { validatePostMessageMiddleware } from '../middleware/validatePostMessageMiddleware.js'
import { createWidgetController } from '../controllers/widgetController.js'

// Mounted at /api/widget in app.js. Visitors authenticate with a widget session token
// (Authorization: Bearer), never with the staff cookie.
export function createWidgetRoutes({ realtimePublisher }) {
  const widgetRoutes = Router()
  const controller = createWidgetController({ realtimePublisher })

  widgetRoutes.post('/sessions', validateStartWidgetSessionMiddleware, controller.startWidgetSession)
  widgetRoutes.get('/session', requireWidgetSessionMiddleware, controller.getWidgetSession)
  widgetRoutes.post('/messages', requireWidgetSessionMiddleware, validatePostMessageMiddleware, controller.postWidgetMessage)

  return widgetRoutes
}
