import { environmentConfig } from '../config/environmentConfig.js'
import { pool } from '../db/databasePool.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { sendWebhook, signWebhookBody } from '../integrations/webhooks/webhookSender.js'
import { findPendingDelivery, recordDeliveryAttempt, recordEndpointResult } from '../repositories/webhooksRepository.js'
import { PermanentJobError } from '../shared/errors.js'
import { isValidUuid } from '../utils/inputValidation.js'
import { decryptSecret } from '../utils/secretBox.js'
import { enqueueJob } from './jobQueue.js'

// The webhook_delivery queue (#240): sends one event to one endpoint. A failed try is normal here (the customer's server is
// down), so it does not fail the job: it is written on the delivery, and a new job tries again later. After the last try
// the delivery is given up, and an endpoint that failed too many times in a row is switched off.

export const WEBHOOK_DELIVERY_QUEUE_NAME = 'webhook_delivery'
export const WEBHOOK_MAXIMUM_ATTEMPTS = 8
export const WEBHOOK_MAXIMUM_FAILURES = 20
const QUEUE_DEFINITION = Object.freeze({
  concurrency: 4,
  // One slow customer cannot hold all the slots.
  perBusinessConcurrency: 2,
  timeoutMilliseconds: 30_000,
  retryBaseDelayMilliseconds: 5_000,
  retryMaximumDelayMilliseconds: 60_000,
})
const FIRST_RETRY_MILLISECONDS = 30_000

// Call it in the transaction that made the delivery.
export async function enqueueWebhookDelivery(transactionClient, { businessId, deliveryId, runAt = null }) {
  await enqueueJob(transactionClient, { queueName: WEBHOOK_DELIVERY_QUEUE_NAME, businessId, payload: { deliveryId }, runAt })
}

// 30 seconds after the first try, then twice as long each time: about an hour in all.
export function retryDelayMilliseconds(attemptCount) {
  return FIRST_RETRY_MILLISECONDS * 2 ** (attemptCount - 1)
}

// A short fixed word for the delivery list. Never the error's own text, which can describe our network.
function readErrorCode(error) {
  if (error?.code === 'NOT_PUBLIC_ADDRESS') {
    return 'not_public'
  }
  if (error?.name === 'TimeoutError' || error?.cause?.name === 'TimeoutError') {
    return 'timeout'
  }
  return 'no_answer'
}

export function createWebhookDeliveryQueue({ send = sendWebhook, now = Date.now } = {}) {
  async function trySend(delivery, signal) {
    const key = environmentConfig.integrationEncryptionKey
    if (!key) {
      throw new Error('Webhooks need INTEGRATION_ENCRYPTION_KEY.')
    }
    const body = JSON.stringify({ id: delivery.id, type: delivery.event_type, createdAt: delivery.created_at, data: delivery.data })
    const signature = signWebhookBody({ secret: decryptSecret(delivery.encrypted_secret, key), body, timestamp: Math.floor(now() / 1000) })
    try {
      const responseStatus = await send({
        url: delivery.url,
        body,
        signal,
        // The delivery id is the same on every try, so the receiver can skip one it has seen.
        headers: { 'Zenvyro-Event': delivery.event_type, 'Zenvyro-Delivery': delivery.id, 'Zenvyro-Signature': signature },
      })
      return { responseStatus, isDelivered: responseStatus >= 200 && responseStatus < 300 }
    } catch (error) {
      signal?.throwIfAborted()
      return { errorCode: readErrorCode(error), isDelivered: false }
    }
  }

  async function handle(job, { signal } = {}) {
    const { deliveryId } = job.payload ?? {}
    const { businessId } = job
    if (!isValidUuid(businessId) || !isValidUuid(deliveryId)) {
      throw new PermanentJobError('webhook_delivery job needs businessId and deliveryId.')
    }
    const delivery = await findPendingDelivery(pool, { businessId, deliveryId })
    if (!delivery) {
      return
    }
    if (!delivery.is_enabled) {
      await recordDeliveryAttempt(pool, { businessId, deliveryId, status: 'failed', errorCode: 'switched_off' })
      return
    }
    const { isDelivered, ...result } = await trySend(delivery, signal)
    const attemptCount = delivery.attempt_count + 1
    const isGivenUp = !isDelivered && attemptCount >= WEBHOOK_MAXIMUM_ATTEMPTS
    const status = isDelivered ? 'delivered' : isGivenUp ? 'failed' : 'pending'

    await runInTransaction(async (client) => {
      const webhookId = await recordDeliveryAttempt(client, { businessId, deliveryId, status, ...result })
      if (!webhookId) {
        return
      }
      if (status === 'pending') {
        await enqueueWebhookDelivery(client, { businessId, deliveryId, runAt: new Date(now() + retryDelayMilliseconds(attemptCount)) })
      } else {
        await recordEndpointResult(client, { businessId, webhookId, isDelivered, maximumFailures: WEBHOOK_MAXIMUM_FAILURES })
      }
    })
  }

  // Our own problem (a lost worker, a missing key) on every attempt: the delivery must not look as if it still waits.
  async function onPermanentFailure(job) {
    const { deliveryId } = job.payload ?? {}
    if (isValidUuid(job.businessId) && isValidUuid(deliveryId)) {
      await recordDeliveryAttempt(pool, { businessId: job.businessId, deliveryId, status: 'failed', errorCode: 'internal' })
    }
  }

  return { ...QUEUE_DEFINITION, handle, onPermanentFailure }
}
