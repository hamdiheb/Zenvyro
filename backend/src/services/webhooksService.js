import { randomBytes } from 'node:crypto'
import { environmentConfig } from '../config/environmentConfig.js'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { normalizeWebhookUrl } from '../integrations/webhooks/publicAddress.js'
import { enqueueWebhookDelivery } from '../jobs/webhookDeliveryJob.js'
import {
  deleteWebhookEndpoint,
  findWebhookDeliveries,
  findWebhookEndpoints,
  insertConversationDeliveries,
  insertTestDelivery,
  insertWebhookEndpoint,
  updateWebhookEndpoint,
} from '../repositories/webhooksRepository.js'
import { ConflictError, NotFoundError, UnavailableError, ValidationError } from '../shared/errors.js'
import { WEBHOOKS_MAXIMUM_COUNT, WEBHOOK_TEST_EVENT } from '../utils/integrationValues.js'
import { encryptSecret } from '../utils/secretBox.js'
import { recordAuditEvent } from './auditLogService.js'

// Webhooks (#240): the workspace's own systems hear about new, escalated and resolved conversations.
const SECRET_PREFIX = 'whsec_'
const SECRET_BYTES = 32
const SHOWN_DELIVERY_COUNT = 20
const NOT_FOUND_MESSAGE = 'Webhook not found.'

const toPublicWebhook = (row) => ({
  id: row.id,
  url: row.url,
  events: row.events,
  isEnabled: row.is_enabled,
  // Deliveries given up in a row, so the page can say why a webhook was switched off.
  failureCount: row.failure_count,
  createdAt: row.created_at,
})

// Adds the event for every webhook that listens to it. Call it in the transaction of the change, after the change: the
// event then exists exactly when the change does. One small query for a business without webhooks.
export async function emitConversationWebhook(transactionClient, { businessId, conversationId, eventType }) {
  for (const deliveryId of await insertConversationDeliveries(transactionClient, { businessId, conversationId, eventType })) {
    await enqueueWebhookDelivery(transactionClient, { businessId, deliveryId })
  }
}

function readUrl(text) {
  const url = normalizeWebhookUrl(text)
  if (!url) {
    throw new ValidationError('The address must be a public https:// address on the normal port, for example https://example.com/zenvyro.')
  }
  return url
}

const recordChange = (client, { businessId, actorUserId, change, details }) =>
  recordAuditEvent(client, { businessId, actorUserId, action: `integration.webhook_${change}`, targetType: 'business', targetId: businessId, details })

// Only the website's name goes to the audit log: the rest of an address can hold a secret.
const hostOf = (url) => ({ host: new URL(url).hostname })

export async function listWebhooks({ businessId }) {
  return {
    isAvailable: Boolean(environmentConfig.integrationEncryptionKey),
    webhooks: (await findWebhookEndpoints(pool, { businessId })).map(toPublicWebhook),
  }
}

// Returns { webhook, secret }. The secret is returned here and nowhere else.
export async function createWebhook({ businessId, actorUserId, url, events }) {
  const key = environmentConfig.integrationEncryptionKey
  if (!key) {
    throw new UnavailableError('Webhooks are not switched on on this server.')
  }
  const cleanUrl = readUrl(url)
  const secret = `${SECRET_PREFIX}${randomBytes(SECRET_BYTES).toString('base64url')}`
  const row = await runInTransaction(async (client) => {
    const inserted = await insertWebhookEndpoint(client, {
      businessId,
      url: cleanUrl,
      events,
      encryptedSecret: encryptSecret(secret, key),
      maximumCount: WEBHOOKS_MAXIMUM_COUNT,
    })
    if (!inserted) {
      throw new ConflictError(`A workspace can have ${WEBHOOKS_MAXIMUM_COUNT} webhooks. Delete one first.`)
    }
    await recordChange(client, { businessId, actorUserId, change: 'created', details: hostOf(cleanUrl) })
    return inserted
  })
  return { webhook: toPublicWebhook(row), secret }
}

export async function changeWebhook({ businessId, actorUserId, webhookId, url, events, isEnabled }) {
  const cleanUrl = url === undefined ? undefined : readUrl(url)
  return runInTransaction(async (client) => {
    const row = await updateWebhookEndpoint(client, { businessId, webhookId, url: cleanUrl, events, isEnabled })
    if (!row) {
      throw new NotFoundError(NOT_FOUND_MESSAGE)
    }
    await recordChange(client, { businessId, actorUserId, change: 'changed', details: { ...hostOf(row.url), isEnabled: row.is_enabled } })
    return toPublicWebhook(row)
  })
}

export async function removeWebhook({ businessId, actorUserId, webhookId }) {
  await runInTransaction(async (client) => {
    if (!(await deleteWebhookEndpoint(client, { businessId, webhookId }))) {
      throw new NotFoundError(NOT_FOUND_MESSAGE)
    }
    await recordChange(client, { businessId, actorUserId, change: 'deleted' })
  })
}

export async function sendTestWebhook({ businessId, webhookId }) {
  await runInTransaction(async (client) => {
    const deliveryId = await insertTestDelivery(client, { businessId, webhookId, eventType: WEBHOOK_TEST_EVENT })
    if (!deliveryId) {
      throw new NotFoundError('This webhook does not exist, or it is switched off.')
    }
    await enqueueWebhookDelivery(client, { businessId, deliveryId })
  })
}

// The latest deliveries of one webhook; an empty list for one that does not exist.
export async function listWebhookDeliveries({ businessId, webhookId }) {
  const rows = await findWebhookDeliveries(pool, { businessId, webhookId, rowLimit: SHOWN_DELIVERY_COUNT })
  return rows.map((row) => ({
    id: row.id,
    eventType: row.event_type,
    status: row.status,
    attemptCount: row.attempt_count,
    responseStatus: row.response_status,
    errorCode: row.error_code,
    lastAttemptAt: row.last_attempt_at,
    createdAt: row.created_at,
  }))
}
