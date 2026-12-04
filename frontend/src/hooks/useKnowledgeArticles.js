import { useCallback, useEffect, useState } from 'react'
import {
  createKnowledgeArticle,
  deleteKnowledgeArticle,
  listKnowledgeArticles,
  updateKnowledgeArticle,
} from '../api/knowledgeArticlesApi.js'

const SEARCH_DEBOUNCE_MILLISECONDS = 300

// The knowledge base list for a search text (server full-text search, debounced). After a save or a delete
// the list loads again, because a search result order can change when an article does.
export function useKnowledgeArticles(searchText) {
  const [articlesState, setArticlesState] = useState({ articles: [], isLoading: true, errorMessage: '' })
  const [reloadCount, setReloadCount] = useState(0)

  useEffect(() => {
    let isCancelled = false
    const searchTimer = setTimeout(() => {
      listKnowledgeArticles({ query: searchText })
        .then((articlesResponse) => {
          if (!isCancelled) {
            setArticlesState({ articles: articlesResponse.articles, isLoading: false, errorMessage: '' })
          }
        })
        .catch((error) => {
          if (!isCancelled) {
            setArticlesState({ articles: [], isLoading: false, errorMessage: error.message })
          }
        })
    }, searchText ? SEARCH_DEBOUNCE_MILLISECONDS : 0)
    return () => {
      isCancelled = true
      clearTimeout(searchTimer)
    }
  }, [searchText, reloadCount])

  const reloadArticles = useCallback(() => setReloadCount((count) => count + 1), [])

  const createArticle = useCallback(
    async (articleFields) => {
      const createResponse = await createKnowledgeArticle(articleFields)
      reloadArticles()
      return createResponse
    },
    [reloadArticles],
  )

  const updateArticle = useCallback(
    async (articleId, changes) => {
      const updateResponse = await updateKnowledgeArticle(articleId, changes)
      reloadArticles()
      return updateResponse
    },
    [reloadArticles],
  )

  const removeArticle = useCallback(
    async (articleId) => {
      await deleteKnowledgeArticle(articleId)
      reloadArticles()
    },
    [reloadArticles],
  )

  return { ...articlesState, createArticle, updateArticle, removeArticle }
}
