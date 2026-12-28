import { Router } from 'express'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { validateUuidParamMiddleware } from '../middleware/validateUuidParamMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { createLabel, deleteLabel, listLabels, updateLabel } from '../controllers/labelsController.js'
import { validate } from '../validation/validate.js'
import { createLabelBody, updateLabelBody } from '../validation/inboxSchemas.js'

// Mounted at /api/labels in app.js. Every staff role reads and creates labels, from the inbox. Changing or deleting one
// touches every conversation that has it, so only owners and admins do that (#229).
export const labelsRoutes = Router()
const requireStaffManager = requireRoleMiddleware(STAFF_MANAGER_ROLES)
const validateLabelId = validateUuidParamMiddleware('labelId', 'Label not found.')

labelsRoutes.use(requireSessionMiddleware)
labelsRoutes.get('/', listLabels)
labelsRoutes.post('/', validate({ body: createLabelBody }), createLabel)
labelsRoutes.patch('/:labelId', requireStaffManager, validateLabelId, validate({ body: updateLabelBody }), updateLabel)
labelsRoutes.delete('/:labelId', requireStaffManager, validateLabelId, deleteLabel)
