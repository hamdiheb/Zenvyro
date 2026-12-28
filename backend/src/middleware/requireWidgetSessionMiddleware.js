import { ForbiddenError, UnauthenticatedError } from '../shared/errors.js'
import { findLiveWidgetSessionForToken } from '../services/widgetSessionService.js'
import { runForBusiness } from '../db/tenantContext.js'

const BEARER_TOKEN_PATTERN = /^Bearer\s+(\S+)$/

// Reads "Authorization: Bearer <token>" and loads the live widget session it belongs to.
// On success it sets request.widgetSession for the controller.
export async function requireWidgetSessionMiddleware(request, _response, nextFunction) {
  const authorizationHeader = request.get('Authorization') ?? ''
  const bearerMatch = BEARER_TOKEN_PATTERN.exec(authorizationHeader)
  if (!bearerMatch) {
    return nextFunction(new UnauthenticatedError('Start a chat session first.'))
  }

  const widgetSession = await findLiveWidgetSessionForToken(bearerMatch[1])
  if (!widgetSession) {
    return nextFunction(new UnauthenticatedError('Your chat session has ended. Start a new chat.'))
  }

  // 403, not 401: the widget keeps the session, so it does not offer to start a new chat (#166).
  if (widgetSession.is_blocked) {
    return nextFunction(new ForbiddenError('This chat is not available.'))
  }

  request.widgetSession = widgetSession
  return runForBusiness(widgetSession.business_id, () => nextFunction())
}
