import {
  createCannedResponseForBusiness,
  deleteCannedResponseForBusiness,
  listCannedResponsesForBusiness,
  updateCannedResponseForBusiness,
} from '../services/cannedResponsesService.js'

export async function listCannedResponses(request, response) {
  const cannedResponses = await listCannedResponsesForBusiness({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ cannedResponses })
}

export async function createCannedResponse(request, response) {
  const cannedResponse = await createCannedResponseForBusiness({
    businessId: request.authenticatedUser.businessId,
    ...request.validatedBody,
  })
  response.status(201).json({ cannedResponse })
}

export async function updateCannedResponse(request, response) {
  const cannedResponse = await updateCannedResponseForBusiness({
    businessId: request.authenticatedUser.businessId,
    cannedResponseId: request.params.cannedResponseId,
    changes: request.validatedBody,
  })
  response.status(200).json({ cannedResponse })
}

export async function deleteCannedResponse(request, response) {
  await deleteCannedResponseForBusiness({
    businessId: request.authenticatedUser.businessId,
    cannedResponseId: request.params.cannedResponseId,
  })
  response.status(204).end()
}
