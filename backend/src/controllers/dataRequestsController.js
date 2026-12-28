import {
  cancelWorkspaceDeletion,
  deleteCustomerData,
  exportCustomerData,
  getWorkspaceDeletionStatus,
  listDataRequestAudit,
  scheduleWorkspaceDeletion,
} from '../services/dataRequestsService.js'
import { changeCustomerBlocked } from '../services/customerBlockingService.js'

// Data subject requests (#203). Owners and admins export and delete customers; only the owner deletes the workspace.

export async function exportCustomer(request, response) {
  const exportDocument = await exportCustomerData({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
    customerId: request.params.customerId,
  })
  response.set('Cache-Control', 'no-store')
  response.set('Content-Disposition', `attachment; filename="customer-${request.params.customerId}.json"`)
  response.status(200).json(exportDocument)
}

export function createDeleteCustomerHandler({ realtimePublisher }) {
  return async function deleteCustomer(request, response) {
    const result = await deleteCustomerData({
      businessId: request.authenticatedUser.businessId,
      actorUserId: request.authenticatedUser.id,
      customerId: request.params.customerId,
      customerName: request.validatedBody.customerName,
      realtimePublisher,
    })
    response.status(200).json({ conversationCount: result.conversationCount, messageCount: result.messageCount })
  }
}

// PUT blocks, DELETE unblocks (#166). Answers { customer: { id, isBlocked } }.
export function createBlockCustomerHandler({ realtimePublisher, isBlocked }) {
  return async function blockCustomer(request, response) {
    await changeCustomerBlocked({
      businessId: request.authenticatedUser.businessId,
      actorUserId: request.authenticatedUser.id,
      customerId: request.params.customerId,
      isBlocked,
      realtimePublisher,
    })
    response.status(200).json({ customer: { id: request.params.customerId, isBlocked } })
  }
}

export async function getDataRequests(request, response) {
  const entries = await listDataRequestAudit({ businessId: request.authenticatedUser.businessId })
  response.set('Cache-Control', 'no-store')
  response.status(200).json({ entries })
}

export async function getWorkspaceDeletion(request, response) {
  const deletion = await getWorkspaceDeletionStatus({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ deletion })
}

export async function scheduleWorkspaceDeletionHandler(request, response) {
  const deletion = await scheduleWorkspaceDeletion({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
    actorEmail: request.authenticatedUser.email,
    ...request.validatedBody,
  })
  response.status(202).json({ deletion })
}

export async function cancelWorkspaceDeletionHandler(request, response) {
  const deletion = await cancelWorkspaceDeletion({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
  })
  response.status(200).json({ deletion })
}
