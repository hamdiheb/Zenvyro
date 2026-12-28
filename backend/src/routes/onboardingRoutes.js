import { Router } from 'express'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { validateChecklistDismissalMiddleware } from '../middleware/validateChecklistDismissalMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { getOnboardingState, putChecklistDismissal } from '../controllers/onboardingController.js'

// Mounted at /api/onboarding in app.js (#241). Everyone on the team sees the checklist; owners and admins dismiss it.
export const onboardingRoutes = Router()

onboardingRoutes.use(requireSessionMiddleware)
onboardingRoutes.get('/', getOnboardingState)
onboardingRoutes.put('/dismissal', requireRoleMiddleware(STAFF_MANAGER_ROLES), validateChecklistDismissalMiddleware, putChecklistDismissal)
