import { createHmac } from 'node:crypto'
import { request as httpsRequest } from 'node:https'
import { createPublicLookup } from './publicAddress.js'

export const WEBHOOK_TIMEOUT_MILLISECONDS = 10_000
const publicLookup = createPublicLookup()

// "t=<unix seconds>,v1=<hex>": HMAC-SHA256 of "<t>.<body>" with the webhook's secret. The time is signed too, so a receiver
// can refuse an old request that somebody sends again.
export function signWebhookBody({ secret, body, timestamp }) {
  const signature = createHmac('sha256', secret).update(`${timestamp}.${body}`, 'utf8').digest('hex')
  return `t=${timestamp},v1=${signature}`
}

// Sends one webhook. Resolves with the status code; rejects when there was no answer. Redirects are not followed, and the
// body of the answer is thrown away unread: nothing of it may come back to the person who chose the address.
export function sendWebhook({ url, body, headers, signal }, { request = httpsRequest, lookup = publicLookup, timeoutMilliseconds = WEBHOOK_TIMEOUT_MILLISECONDS } = {}) {
  const deadline = AbortSignal.timeout(timeoutMilliseconds)
  return new Promise((resolve, reject) => {
    const outgoing = request(url, {
      method: 'POST',
      headers: { ...headers, 'Content-Type': 'application/json', 'Content-Length': Buffer.byteLength(body), 'User-Agent': 'Zenvyro-Webhooks/1' },
      lookup,
      // No connection is kept: each delivery checks the address again.
      agent: false,
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    })
    outgoing.on('response', (response) => {
      resolve(response.statusCode)
      response.destroy()
    })
    outgoing.on('error', reject)
    outgoing.end(body)
  })
}
