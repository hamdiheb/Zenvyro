import { createApiKey, listApiKeys, revokeApiKey } from '../services/apiKeysService.js'
import {
  changeWebhook,
  createWebhook,
  listWebhookDeliveries,
  listWebhooks,
  removeWebhook,
  sendTestWebhook,
} from '../services/webhooksService.js'

// API keys and webhooks of the caller's own business (#240). Owners and admins only (businessRoutes.js).
const readContext = (request) => ({ businessId: request.authenticatedUser.businessId, actorUserId: request.authenticatedUser.id })

export async function getApiKeys(request, response) {
  response.status(200).json({ apiKeys: await listApiKeys(readContext(request)) })
}

// The only answer that holds the key, so no cache may keep it.
export async function postApiKey(request, response) {
  const created = await createApiKey({
    businessId: request.authenticatedUser.businessId,
    user: request.authenticatedUser,
    ...request.validatedBody,
  })
  response.set('Cache-Control', 'no-store').status(201).json(created)
}

export async function deleteApiKeyHandler(request, response) {
  await revokeApiKey({ ...readContext(request), apiKeyId: request.params.apiKeyId })
  response.status(204).end()
}

export async function getWebhooks(request, response) {
  response.status(200).json(await listWebhooks(readContext(request)))
}

// The only answer that holds the signing secret.
export async function postWebhook(request, response) {
  const created = await createWebhook({ ...readContext(request), ...request.validatedBody })
  response.set('Cache-Control', 'no-store').status(201).json(created)
}

export async function patchWebhook(request, response) {
  const webhook = await changeWebhook({ ...readContext(request), webhookId: request.params.webhookId, ...request.validatedBody })
  response.status(200).json({ webhook })
}

export async function deleteWebhook(request, response) {
  await removeWebhook({ ...readContext(request), webhookId: request.params.webhookId })
  response.status(204).end()
}

export async function postWebhookTest(request, response) {
  await sendTestWebhook({ ...readContext(request), webhookId: request.params.webhookId })
  response.status(202).json({})
}

export async function getWebhookDeliveries(request, response) {
  const deliveries = await listWebhookDeliveries({ ...readContext(request), webhookId: request.params.webhookId })
  response.status(200).json({ deliveries })
}
