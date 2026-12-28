import { Router } from 'express'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { validateCreateTeamMiddleware, validateUpdateTeamMiddleware } from '../middleware/validateTeamMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { deleteTeam, getTeams, patchTeam, postTeam } from '../controllers/teamsController.js'

// Mounted at /api/teams in app.js (#230). Every staff role reads the teams, for the inbox; owners and admins change them.
export const teamsRoutes = Router()
const requireStaffManager = requireRoleMiddleware(STAFF_MANAGER_ROLES)
const validateTeamId = validateUuidParamMiddleware('teamId', 'Team not found.')

teamsRoutes.use(requireSessionMiddleware)
teamsRoutes.get('/', getTeams)
teamsRoutes.post('/', requireStaffManager, validateCreateTeamMiddleware, postTeam)
teamsRoutes.patch('/:teamId', requireStaffManager, validateTeamId, validateUpdateTeamMiddleware, patchTeam)
teamsRoutes.delete('/:teamId', requireStaffManager, validateTeamId, deleteTeam)
