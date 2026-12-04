import { pool } from '../db/databasePool.js'
import { ApplicationError } from '../utils/applicationError.js'
import {
  findArticleSummariesForBusiness,
  findArticleForBusiness,
  insertArticle,
  updateArticle,
  deleteArticle,
} from '../repositories/knowledgeArticlesRepository.js'

const ARTICLE_NOT_FOUND_MESSAGE = 'Article not found.'

function toPublicArticle(articleRow) {
  return {
    id: articleRow.id,
    title: articleRow.title,
    body: articleRow.body,
    tags: articleRow.tags,
    language: articleRow.language,
    createdAt: articleRow.created_at,
    updatedAt: articleRow.updated_at,
  }
}

function toPublicArticleSummary(articleRow) {
  return {
    id: articleRow.id,
    title: articleRow.title,
    bodyPreview: articleRow.body_preview,
    tags: articleRow.tags,
    language: articleRow.language,
    createdAt: articleRow.created_at,
    updatedAt: articleRow.updated_at,
  }
}

// Knowledge articles are not versioned: editing one does not write a config version.
export async function listArticlesForBusiness({ businessId, searchText, limit }) {
  const articleRows = await findArticleSummariesForBusiness(pool, { businessId, searchText, limit })
  return articleRows.map(toPublicArticleSummary)
}

export async function getArticleForBusiness({ businessId, articleId }) {
  const articleRow = await findArticleForBusiness(pool, { businessId, articleId })
  if (!articleRow) {
    throw new ApplicationError(404, ARTICLE_NOT_FOUND_MESSAGE)
  }
  return toPublicArticle(articleRow)
}

export async function createArticleForBusiness({ businessId, article }) {
  const articleRow = await insertArticle(pool, { businessId, ...article })
  return toPublicArticle(articleRow)
}

export async function updateArticleForBusiness({ businessId, articleId, changes }) {
  const articleRow = await updateArticle(pool, { businessId, articleId, changes })
  if (!articleRow) {
    throw new ApplicationError(404, ARTICLE_NOT_FOUND_MESSAGE)
  }
  return toPublicArticle(articleRow)
}

export async function deleteArticleForBusiness({ businessId, articleId }) {
  const isDeleted = await deleteArticle(pool, { businessId, articleId })
  if (!isDeleted) {
    throw new ApplicationError(404, ARTICLE_NOT_FOUND_MESSAGE)
  }
}
