import { formatEuropeanDateTime } from './dateFormatting.js'

// The words of webhooks (#240).
export const WEBHOOK_EVENT_OPTIONS = [
  { value: 'conversation.created', label: 'A new conversation starts' },
  { value: 'conversation.escalated', label: 'A conversation is escalated' },
  { value: 'conversation.resolved', label: 'A conversation is resolved' },
]

const ERROR_TEXTS = {
  timeout: 'your server did not answer in 10 seconds',
  no_answer: 'your server could not be reached',
  not_public: 'the address is not on the public internet',
  switched_off: 'the webhook was switched off',
  internal: 'a problem at Zenvyro',
}

function describeProblem({ errorCode, responseStatus }) {
  return ERROR_TEXTS[errorCode] ?? (responseStatus ? `your server answered ${responseStatus}` : ERROR_TEXTS.no_answer)
}

// One sentence about one delivery.
export function describeWebhookDelivery(delivery) {
  const { status, attemptCount, responseStatus } = delivery
  if (status === 'delivered') {
    return `Received (${responseStatus})`
  }
  if (attemptCount === 0) {
    return status === 'failed' ? `Not sent: ${describeProblem(delivery)}` : 'On its way'
  }
  const attempts = `${attemptCount} ${attemptCount === 1 ? 'try' : 'tries'}`
  return status === 'failed'
    ? `Given up after ${attempts}: ${describeProblem(delivery)}`
    : `Will be tried again, ${attempts} so far: ${describeProblem(delivery)}`
}

export const describeDeliveryTime = (delivery) => formatEuropeanDateTime(delivery.lastAttemptAt ?? delivery.createdAt)

// Checks the signature of a webhook on the customer's own server.
export const WEBHOOK_SIGNATURE_SNIPPET = `import { createHmac, timingSafeEqual } from 'node:crypto'

// rawBody: the request body as text, exactly as it arrived.
export function isFromZenvyro(rawBody, signatureHeader, secret) {
  const [, time, signature] = /^t=(\\d+),v1=([0-9a-f]{64})$/.exec(signatureHeader ?? '') ?? []
  // Older than 5 minutes: somebody may be sending an old request again.
  if (!time || Math.abs(Date.now() / 1000 - Number(time)) > 300) return false
  const expected = createHmac('sha256', secret).update(time + '.' + rawBody).digest()
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'))
}

// isFromZenvyro(rawBody, request.headers['zenvyro-signature'], process.env.ZENVYRO_WEBHOOK_SECRET)`
