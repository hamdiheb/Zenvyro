import { ValidationError } from '../shared/errors.js'
import { ARTICLE_SEARCH_MAXIMUM_LENGTH } from '../utils/knowledgeArticleValues.js'
import { readQueryText } from '../utils/inputValidation.js'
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

// GET /api/widget/help-articles: the same two values and an optional search text q (#228).
export function validateHelpArticlesMiddleware(request, response, nextFunction) {
  return validateWidgetSettingsMiddleware(request, response, (error) => {
    if (error) {
      return nextFunction(error)
    }
    const searchText = readQueryText(request.query, 'q')
    if (searchText === null || (searchText?.length ?? 0) > ARTICLE_SEARCH_MAXIMUM_LENGTH) {
      return nextFunction(new ValidationError(`q must be one text of at most ${ARTICLE_SEARCH_MAXIMUM_LENGTH} characters.`))
    }
    request.validatedQuery.searchText = searchText || null
    return nextFunction()
  })
}
