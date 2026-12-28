import { Router } from 'express'
import { requireSessionMiddleware } from '../middleware/requireSessionMiddleware.js'
import { requireRoleMiddleware } from '../middleware/requireRoleMiddleware.js'
import {
  validateCustomerIdMiddleware,
  validateDeleteCustomerMiddleware,
} from '../middleware/validateDataRequestMiddleware.js'
import { STAFF_MANAGER_ROLES } from '../utils/userRoles.js'
import { createBlockCustomerHandler, createDeleteCustomerHandler, exportCustomer, getDataRequests } from '../controllers/dataRequestsController.js'

// Data subject requests (#203) and blocking (#166) for one customer. Owners and admins only.
// Mounted at /api/customers in app.js.
export function createCustomersRoutes({ realtimePublisher }) {
  const customersRoutes = Router()
  customersRoutes.use(requireSessionMiddleware, requireRoleMiddleware(STAFF_MANAGER_ROLES))
  // POST, not GET: an export is recorded in the audit log, so a link prefetch must not trigger one.
  customersRoutes.post('/:customerId/export', validateCustomerIdMiddleware, exportCustomer)
  customersRoutes.put('/:customerId/block', validateCustomerIdMiddleware, createBlockCustomerHandler({ realtimePublisher, isBlocked: true }))
  customersRoutes.delete('/:customerId/block', validateCustomerIdMiddleware, createBlockCustomerHandler({ realtimePublisher, isBlocked: false }))
  customersRoutes.delete(
    '/:customerId',
    validateCustomerIdMiddleware,
    validateDeleteCustomerMiddleware,
    createDeleteCustomerHandler({ realtimePublisher }),
  )
  return customersRoutes
}

// The audit log of exports and deletions. Mounted at /api/data-requests in app.js.
export const dataRequestsRoutes = Router()
dataRequestsRoutes.use(requireSessionMiddleware, requireRoleMiddleware(STAFF_MANAGER_ROLES))
dataRequestsRoutes.get('/', getDataRequests)
