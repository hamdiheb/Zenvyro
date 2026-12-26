import { ValidationError } from '../shared/errors.js'
import { readEmbedOrigin, WIDGET_KEY_PATTERN } from '../utils/widgetRequestValues.js'

// GET /api/widget/settings?widgetKey=wk_…&embedOrigin=https://shop.example (#209).
export function validateWidgetSettingsMiddleware(request, _response, nextFunction) {
  const { widgetKey, embedOrigin } = request.query
  if (typeof widgetKey !== 'string' || !WIDGET_KEY_PATTERN.test(widgetKey)) {
    return nextFunction(new ValidationError('widgetKey is required and must be a valid widget key.'))
  }
  request.validatedQuery = { widgetKey, embedOrigin: readEmbedOrigin(embedOrigin) }
  return nextFunction()
}
