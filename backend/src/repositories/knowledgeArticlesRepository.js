import { buildLanguageAwareSearchSql } from '../utils/textSearchConfig.js'

// SQL for knowledge_articles (#40). Every query filters by business_id.
// Search uses the stored tsvector (GIN index). websearch_to_tsquery accepts any user text without errors. The stored
// vector follows each article's language (#219), so the query is read with the configuration of that language.
const ARTICLE_COLUMNS = `id, title, body, tags, language, is_public, created_at, updated_at`
const ARTICLE_SUMMARY_PREVIEW_LENGTH = 200
const SEARCH_SQL = buildLanguageAwareSearchSql({ queryReference: '$2' })

// Without searchText: newest edits first. With it: best match first, only matching articles.
export async function findArticleSummariesForBusiness(databaseExecutor, { businessId, searchText, limit }) {
  const summaryColumns = `id, title, left(body, ${ARTICLE_SUMMARY_PREVIEW_LENGTH}) AS body_preview, tags, language, is_public,
    created_at, updated_at`
  if (searchText) {
    const result = await databaseExecutor.query(
      `SELECT ${summaryColumns}
       FROM knowledge_articles
       WHERE business_id = $1 AND ${SEARCH_SQL.matchSql}
       ORDER BY ${SEARCH_SQL.rankSql} DESC, updated_at DESC, id
       LIMIT $3`,
      [businessId, searchText, limit],
    )
    return result.rows
  }
  const result = await databaseExecutor.query(
    `SELECT ${summaryColumns}
     FROM knowledge_articles
     WHERE business_id = $1
     ORDER BY updated_at DESC, id
     LIMIT $2`,
    [businessId, limit],
  )
  return result.rows
}

export async function findArticleForBusiness(databaseExecutor, { businessId, articleId }) {
  const result = await databaseExecutor.query(
    `SELECT ${ARTICLE_COLUMNS} FROM knowledge_articles WHERE business_id = $1 AND id = $2`,
    [businessId, articleId],
  )
  return result.rows[0] ?? null
}

export async function insertArticle(databaseExecutor, { businessId, title, body, tags, language, isPublic = false }) {
  const result = await databaseExecutor.query(
    `INSERT INTO knowledge_articles (business_id, title, body, tags, language, is_public)
     VALUES ($1, $2, $3, $4::text[], $5, $6)
     RETURNING ${ARTICLE_COLUMNS}`,
    [businessId, title, body, tags, language, isPublic],
  )
  return result.rows[0]
}

// Only the fields present in changes are updated. Returns null when the article is not in this business.
export async function updateArticle(databaseExecutor, { businessId, articleId, changes }) {
  const result = await databaseExecutor.query(
    `UPDATE knowledge_articles
     SET title = COALESCE($3::text, title),
         body = COALESCE($4::text, body),
         tags = COALESCE($5::text[], tags),
         language = COALESCE($6::text, language),
         is_public = COALESCE($7::boolean, is_public),
         updated_at = now()
     WHERE business_id = $1 AND id = $2
     RETURNING ${ARTICLE_COLUMNS}`,
    [
      businessId,
      articleId,
      changes.title ?? null,
      changes.body ?? null,
      changes.tags ?? null,
      changes.language ?? null,
      changes.isPublic ?? null,
    ],
  )
  return result.rows[0] ?? null
}

export async function deleteArticle(databaseExecutor, { businessId, articleId }) {
  const result = await databaseExecutor.query(
    `DELETE FROM knowledge_articles WHERE business_id = $1 AND id = $2`,
    [businessId, articleId],
  )
  return result.rowCount > 0
}

// Retrieval for the autopilot (#44): the best matching articles of this business for a websearch query, with
// their full body. The caller builds the query (see src/autopilot/knowledgeRetrieval.js).
// language: the customer's language, when known. An article in it ranks higher (half as much again), it is not the
// only one that can be found.
export async function findArticlesForRetrieval(databaseExecutor, { businessId, searchQuery, limit, language = null }) {
  const result = await databaseExecutor.query(
    `SELECT id, title, body, language
     FROM knowledge_articles
     WHERE business_id = $1 AND ${SEARCH_SQL.matchSql}
     ORDER BY ${SEARCH_SQL.rankSql} * (CASE WHEN language = $4::text THEN 1.5 ELSE 1 END) DESC, updated_at DESC, id
     LIMIT $3`,
    [businessId, searchQuery, limit, language],
  )
  return result.rows
}

// The help tab of the chat (#228): titles of the public articles only. Without searchText: the visitor's language first,
// then by title. With it: best match first.
export async function findPublicArticleTitles(databaseExecutor, { businessId, searchText, language, limit }) {
  const result = searchText
    ? await databaseExecutor.query(
        `SELECT id, title
         FROM knowledge_articles
         WHERE business_id = $1 AND is_public AND ${SEARCH_SQL.matchSql}
         ORDER BY ${SEARCH_SQL.rankSql} DESC, title, id
         LIMIT $3`,
        [businessId, searchText, limit],
      )
    : await databaseExecutor.query(
        `SELECT id, title
         FROM knowledge_articles
         WHERE business_id = $1 AND is_public
         ORDER BY (language = $2::text) DESC NULLS LAST, title, id
         LIMIT $3`,
        [businessId, language, limit],
      )
  return result.rows
}

export async function findPublicArticle(databaseExecutor, { businessId, articleId }) {
  const result = await databaseExecutor.query(
    `SELECT id, title, body FROM knowledge_articles WHERE business_id = $1 AND id = $2 AND is_public`,
    [businessId, articleId],
  )
  return result.rows[0] ?? null
}
