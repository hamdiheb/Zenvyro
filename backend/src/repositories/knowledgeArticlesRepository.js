// SQL for knowledge_articles (#40). Every query filters by business_id.
// Search uses the stored tsvector (GIN index). websearch_to_tsquery accepts any user text without errors.
const ARTICLE_COLUMNS = `id, title, body, tags, language, created_at, updated_at`
const ARTICLE_SUMMARY_PREVIEW_LENGTH = 200

// Without searchText: newest edits first. With it: best match first, only matching articles.
export async function findArticleSummariesForBusiness(databaseExecutor, { businessId, searchText, limit }) {
  const summaryColumns = `id, title, left(body, ${ARTICLE_SUMMARY_PREVIEW_LENGTH}) AS body_preview, tags, language,
    created_at, updated_at`
  if (searchText) {
    const result = await databaseExecutor.query(
      `SELECT ${summaryColumns}
       FROM knowledge_articles
       WHERE business_id = $1 AND search_vector @@ websearch_to_tsquery('english', $2)
       ORDER BY ts_rank(search_vector, websearch_to_tsquery('english', $2)) DESC, updated_at DESC, id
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

export async function insertArticle(databaseExecutor, { businessId, title, body, tags, language }) {
  const result = await databaseExecutor.query(
    `INSERT INTO knowledge_articles (business_id, title, body, tags, language)
     VALUES ($1, $2, $3, $4::text[], $5)
     RETURNING ${ARTICLE_COLUMNS}`,
    [businessId, title, body, tags, language],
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
export async function findArticlesForRetrieval(databaseExecutor, { businessId, searchQuery, limit }) {
  const result = await databaseExecutor.query(
    `SELECT id, title, body, language
     FROM knowledge_articles
     WHERE business_id = $1 AND search_vector @@ websearch_to_tsquery('english', $2)
     ORDER BY ts_rank(search_vector, websearch_to_tsquery('english', $2)) DESC, updated_at DESC, id
     LIMIT $3`,
    [businessId, searchQuery, limit],
  )
  return result.rows
}
