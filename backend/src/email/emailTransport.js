import { environmentConfig } from '../config/environmentConfig.js'

// How emails leave Zenvyro (#200). A transport has one method:
//   send({ recipient, subject, text, html, idempotencyKey }) -> { providerMessageId }
// It throws an EmailTransportError; isRetryable says whether trying again can help.
//
// EMAIL_PROVIDER=resend with RESEND_API_KEY selects Resend. Anything else means no transport: email is off,
// and features fall back (an invitation returns its link to the inviter instead).

export class EmailTransportError extends Error {
  constructor(message, { statusCode = null, isRetryable }) {
    super(message)
    this.name = 'EmailTransportError'
    this.statusCode = statusCode
    this.isRetryable = isRetryable
  }
}

const RESEND_TIMEOUT_MILLISECONDS = 15_000
// Resend answers these when trying again later can work: timeout, concurrent idempotent request, rate limit.
const RETRYABLE_CLIENT_STATUS_CODES = new Set([408, 409, 429])

// Resend's HTTP API (https://resend.com/docs/api-reference/emails/send-email). The idempotency key makes a
// retried job send the email once, for 24 hours.
export function createResendEmailTransport({
  apiKey,
  baseUrl,
  fromAddress,
  replyToAddress = '',
  fetchImplementation = fetch,
}) {
  return Object.freeze({
    async send({ recipient, subject, text, html, idempotencyKey }) {
      let response
      try {
        response = await fetchImplementation(`${baseUrl}/emails`, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            ...(idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {}),
          },
          body: JSON.stringify({
            from: fromAddress,
            'to': [recipient],
            subject,
            text,
            html,
            ...(replyToAddress ? { reply_to: replyToAddress } : {}),
          }),
          signal: AbortSignal.timeout(RESEND_TIMEOUT_MILLISECONDS),
        })
      } catch (error) {
        throw new EmailTransportError(`Resend could not be reached: ${error.message}`, { isRetryable: true })
      }

      const responseBody = await response.json().catch(() => null)
      if (!response.ok) {
        // Resend's error name and message say what is wrong (for example an unverified domain), never the key.
        const reason = [responseBody?.name, responseBody?.message].filter(Boolean).join(': ') || 'no details'
        const isRetryable = response.status >= 500 || RETRYABLE_CLIENT_STATUS_CODES.has(response.status)
        throw new EmailTransportError(`Resend answered ${response.status} (${reason}).`, {
          statusCode: response.status,
          isRetryable,
        })
      }
      return { providerMessageId: responseBody?.id ?? null }
    },
  })
}

// Keeps sent emails in memory, for tests and local development.
export function createMemoryEmailTransport() {
  const sentEmails = []
  return Object.freeze({
    sentEmails,
    async send(email) {
      sentEmails.push(email)
      return { providerMessageId: `memory-${sentEmails.length}` }
    },
  })
}

function createConfiguredTransport() {
  const { emailConfig } = environmentConfig
  if (emailConfig.provider !== 'resend') {
    return null
  }
  return createResendEmailTransport({
    apiKey: emailConfig.resendApiKey,
    baseUrl: emailConfig.resendBaseUrl,
    fromAddress: emailConfig.fromAddress,
    replyToAddress: emailConfig.replyToAddress,
  })
}

let activeTransport = createConfiguredTransport()

// The transport in use, or null when email is off.
export function getEmailTransport() {
  return activeTransport
}

export function isEmailDeliveryEnabled() {
  return activeTransport !== null
}

// Swaps the transport (tests). Passing nothing goes back to the configured one.
export function setEmailTransport(transport = createConfiguredTransport()) {
  activeTransport = transport
}
