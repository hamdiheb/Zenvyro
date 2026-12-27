import { pool } from '../db/databasePool.js'
import { findArticlesForRetrieval } from '../repositories/knowledgeArticlesRepository.js'

// Finds the knowledge articles an AI reply may use (#44). Only this business's articles, by full-text search
// over the customer's recent words. The articles are passed to the model as data, never as instructions.
//
// The words are joined with "or": websearch_to_tsquery joins plain words with AND, and a customer's question
// rarely contains every word of an article. ts_rank then puts the article that matches most words first.

export const RETRIEVED_ARTICLE_LIMIT = 4
// Long articles are cut, so a few articles fit the prompt's budget.
export const RETRIEVED_ARTICLE_BODY_MAXIMUM_LENGTH = 2_000
const SEARCH_WORD_LIMIT = 30
const SEARCH_WORD_MINIMUM_LENGTH = 3
// Words that say nothing about the topic. Postgres drops English stop words itself; these are support filler.
const IGNORED_WORDS = new Set(['hello', 'hi', 'hey', 'thanks', 'thank', 'please', 'help', 'can', 'could', 'would', 'want', 'need'])

// Builds the websearch query from the customer's text, or null when it has no useful word.
export function buildKnowledgeSearchQuery(customerText) {
  const words = String(customerText ?? '')
    .toLowerCase()
    .match(/[\p{L}\p{N}]+/gu) ?? []
  const uniqueWords = [...new Set(words)]
    .filter((word) => word.length >= SEARCH_WORD_MINIMUM_LENGTH && !IGNORED_WORDS.has(word))
    .slice(0, SEARCH_WORD_LIMIT)
  return uniqueWords.length > 0 ? uniqueWords.join(' or ') : null
}

export async function retrieveKnowledgeArticles({ businessId, customerText, limit = RETRIEVED_ARTICLE_LIMIT, language = null }) {
  const searchQuery = buildKnowledgeSearchQuery(customerText)
  if (!searchQuery) {
    return []
  }
  const articleRows = await findArticlesForRetrieval(pool, { businessId, searchQuery, limit, language })
  return articleRows.map((articleRow) => ({
    id: articleRow.id,
    title: articleRow.title,
    body: articleRow.body.slice(0, RETRIEVED_ARTICLE_BODY_MAXIMUM_LENGTH),
    language: articleRow.language,
  }))
}
