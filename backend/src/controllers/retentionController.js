import {
  getConversationRetention,
  previewConversationRetention,
  setConversationRetention,
} from '../services/retentionService.js'

// How long the caller's business keeps resolved conversations (#210).

export async function getRetention(request, response) {
  const retention = await getConversationRetention({ businessId: request.authenticatedUser.businessId })
  response.status(200).json({ retention })
}

export async function getRetentionPreview(request, response) {
  const preview = await previewConversationRetention({
    businessId: request.authenticatedUser.businessId,
    months: request.validatedQuery.months,
  })
  response.status(200).json(preview)
}

export async function putRetention(request, response) {
  const retention = await setConversationRetention({
    businessId: request.authenticatedUser.businessId,
    actorUserId: request.authenticatedUser.id,
    months: request.validatedBody.months,
  })
  response.status(200).json({ retention })
}
