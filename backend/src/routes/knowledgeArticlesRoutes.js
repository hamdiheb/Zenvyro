import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import {
  validateCreateKnowledgeArticleMiddleware,
  validateUpdateKnowledgeArticleMiddleware,
  validateListKnowledgeArticlesMiddleware,
} from '../middleware/validateKnowledgeArticleMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import {
  listKnowledgeArticles,
  getKnowledgeArticle,
  createKnowledgeArticle,
  updateKnowledgeArticle,
  deleteKnowledgeArticle,
} from '../controllers/knowledgeArticlesController.js'

// Mounted at /api/knowledge-articles in app.js. Every staff role can read and search; only owners and
// admins can write.
export const knowledgeArticlesRoutes = Router()
const requireStaffManager = requireRoleMiddleware(STAFF_MANAGER_ROLES)
const validateArticleId = validateUuidParamMiddleware('articleId', 'Article not found.')

knowledgeArticlesRoutes.use(requireSessionMiddleware)
knowledgeArticlesRoutes.get('/', validateListKnowledgeArticlesMiddleware, listKnowledgeArticles)
knowledgeArticlesRoutes.get('/:articleId', validateArticleId, getKnowledgeArticle)
knowledgeArticlesRoutes.post('/', requireStaffManager, validateCreateKnowledgeArticleMiddleware, createKnowledgeArticle)
knowledgeArticlesRoutes.patch(
  '/:articleId',
  requireStaffManager,
  validateArticleId,
  validateUpdateKnowledgeArticleMiddleware,
  updateKnowledgeArticle,
)
knowledgeArticlesRoutes.delete('/:articleId', requireStaffManager, validateArticleId, deleteKnowledgeArticle)
