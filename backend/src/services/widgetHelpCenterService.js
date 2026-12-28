import { pool } from '../db/databasePool.js'
import { NotFoundError } from '../shared/errors.js'
import { findPublicArticle, findPublicArticleTitles } from '../repositories/knowledgeArticlesRepository.js'
import { readPrimaryLanguage } from '../utils/languageCodes.js'
import { requireBusinessForWidget } from './widgetSessionService.js'
import { readWidgetSettings } from './widgetSettingsService.js'
import { ARTICLE_NOT_FOUND_MESSAGE } from '../shared/messages.js'
import { runForBusiness } from '../db/tenantContext.js'

// The help tab of the chat (#228): the articles a business marked as public, for anyone who has the widget key.
// While the tab is off there are no public articles, whatever the articles say.
const HELP_ARTICLES_MAXIMUM_COUNT = 50

async function requireHelpCenter({ widgetKey, embedOrigin }) {
  const { id: businessId } = await requireBusinessForWidget({ widgetKey, embedOrigin })
  const { showHelpCenter } = await runForBusiness(businessId, () => readWidgetSettings({ businessId }))
  return showHelpCenter ? businessId : null
}

// Articles in the visitor's language come first.
export async function listHelpArticles({ widgetKey, embedOrigin, searchText, browserLanguageHeader }) {
  const businessId = await requireHelpCenter({ widgetKey, embedOrigin })
  if (!businessId) {
    return []
  }
  return runForBusiness(businessId, () =>
    findPublicArticleTitles(pool, {
      businessId,
      searchText,
      language: readPrimaryLanguage(browserLanguageHeader),
      limit: HELP_ARTICLES_MAXIMUM_COUNT,
    }),
  )
}

export async function getHelpArticle({ widgetKey, embedOrigin, articleId }) {
  const businessId = await requireHelpCenter({ widgetKey, embedOrigin })
  const article = businessId ? await runForBusiness(businessId, () => findPublicArticle(pool, { businessId, articleId })) : null
  if (!article) {
    throw new NotFoundError(ARTICLE_NOT_FOUND_MESSAGE)
  }
  return article
}
