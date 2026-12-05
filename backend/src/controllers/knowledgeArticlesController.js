import {
  listArticlesForBusiness,
  getArticleForBusiness,
  createArticleForBusiness,
  updateArticleForBusiness,
  deleteArticleForBusiness,
} from '../services/knowledgeArticlesService.js'

export async function listKnowledgeArticles(request, response) {
  const articles = await listArticlesForBusiness({
    businessId: request.authenticatedUser.businessId,
    searchText: request.validatedQuery.searchText,
    limit: request.validatedQuery.limit,
  })
  response.status(200).json({ articles })
}

export async function getKnowledgeArticle(request, response) {
  const article = await getArticleForBusiness({
    businessId: request.authenticatedUser.businessId,
    articleId: request.params.articleId,
  })
  response.status(200).json({ article })
}

export async function createKnowledgeArticle(request, response) {
  const article = await createArticleForBusiness({
    businessId: request.authenticatedUser.businessId,
    article: request.validatedBody,
  })
  response.status(201).json({ article })
}

export async function updateKnowledgeArticle(request, response) {
  const article = await updateArticleForBusiness({
    businessId: request.authenticatedUser.businessId,
    articleId: request.params.articleId,
    changes: request.validatedBody,
  })
  response.status(200).json({ article })
}

export async function deleteKnowledgeArticle(request, response) {
  await deleteArticleForBusiness({
    businessId: request.authenticatedUser.businessId,
    articleId: request.params.articleId,
  })
  response.status(204).end()
}
