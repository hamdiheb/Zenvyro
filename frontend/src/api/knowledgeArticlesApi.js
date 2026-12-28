import { requestJson, buildQueryString } from './apiClient.js'

const ARTICLES_BASE_PATH = '/api/knowledge-articles'
export const ARTICLE_LIST_LIMIT = 50

// { articles: [{ id, title, bodyPreview, tags, language, isPublic, createdAt, updatedAt }] }. q is a full-text search.
// There is no cursor: the list is capped at `limit` (50), best match first when searching.
export function listKnowledgeArticles({ query = '', limit = ARTICLE_LIST_LIMIT } = {}) {
  return requestJson(`${ARTICLES_BASE_PATH}${buildQueryString({ q: query.trim(), limit })}`)
}

// { article: { id, title, body, tags, language, isPublic, createdAt, updatedAt } }. isPublic: visitors can read it in the chat (#228).
export function getKnowledgeArticle(articleId) {
  return requestJson(`${ARTICLES_BASE_PATH}/${articleId}`)
}

export function createKnowledgeArticle({ title, body, tags, language, isPublic }) {
  return requestJson(ARTICLES_BASE_PATH, { method: 'POST', body: { title, body, tags, language, isPublic } })
}

export function updateKnowledgeArticle(articleId, changes) {
  return requestJson(`${ARTICLES_BASE_PATH}/${articleId}`, { method: 'PATCH', body: changes })
}

export function deleteKnowledgeArticle(articleId) {
  return requestJson(`${ARTICLES_BASE_PATH}/${articleId}`, { method: 'DELETE' })
}
