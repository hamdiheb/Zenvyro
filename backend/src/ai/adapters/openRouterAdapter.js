import { AiProviderError, AI_ERROR_CODES } from '../aiProviderError.js'

// The only module that talks to OpenRouter. Business code never imports it: it calls completeJson from
// aiClient.js. `fetchFunction` is injectable, the same pattern as geoOriginService.
//
// complete({ model, messages, jsonSchema, signal }) -> { rawText, usage: { inputTokens, outputTokens, costInUsd } }
// It makes exactly one HTTP call and throws an AiProviderError. Timeouts, retries and fallbacks are decorators.

function parseRetryAfterInMilliseconds(headerValue) {
  if (!headerValue) return null
  const seconds = Number(headerValue)
  if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000)
  const dateInMilliseconds = Date.parse(headerValue)
  return Number.isNaN(dateInMilliseconds) ? null : Math.max(0, dateInMilliseconds - Date.now())
}

export function createOpenRouterAdapter({ apiKey, baseUrl, fetchFunction = fetch }) {
  return {
    providerName: 'openrouter',
    async complete({ model, messages, jsonSchema, signal }) {
      if (!apiKey) {
        throw new AiProviderError(AI_ERROR_CODES.notConfigured, 'OPENROUTER_API_KEY is not set')
      }

      let response
      try {
        response = await fetchFunction(`${baseUrl}/chat/completions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model,
            messages,
            response_format: {
              type: 'json_schema',
              json_schema: { name: 'structured_reply', strict: true, schema: jsonSchema },
            },
            // Conversation data goes to the provider. Ask OpenRouter to route only to providers that do not store or train on it.
            provider: { data_collection: 'deny', require_parameters: true },
          }),
          signal,
        })
      } catch (error) {
        // An aborted request is turned into a timeout by withTimeout, which owns the signal.
        if (signal?.aborted) throw error
        throw new AiProviderError(AI_ERROR_CODES.networkError, `OpenRouter request failed: ${error.message}`, { cause: error })
      }

      if (response.status === 429) {
        throw new AiProviderError(AI_ERROR_CODES.rateLimited, 'OpenRouter rate limit reached', {
          statusCode: 429,
          retryAfterInMilliseconds: parseRetryAfterInMilliseconds(response.headers?.get?.('retry-after')),
        })
      }
      if (response.status >= 500) {
        throw new AiProviderError(AI_ERROR_CODES.providerError, `OpenRouter returned ${response.status}`, {
          statusCode: response.status,
          retryAfterInMilliseconds: parseRetryAfterInMilliseconds(response.headers?.get?.('retry-after')),
        })
      }
      if (!response.ok) {
        throw new AiProviderError(AI_ERROR_CODES.badRequest, `OpenRouter rejected the request with ${response.status}`, {
          statusCode: response.status,
        })
      }

      let body
      try {
        body = await response.json()
      } catch (error) {
        throw new AiProviderError(AI_ERROR_CODES.providerError, 'OpenRouter sent a body that is not JSON', { cause: error })
      }
      return {
        rawText: body?.choices?.[0]?.message?.content ?? '',
        usage: {
          inputTokens: body?.usage?.prompt_tokens ?? null,
          outputTokens: body?.usage?.completion_tokens ?? null,
          // What OpenRouter charged for this call, in US dollars.
          costInUsd: body?.usage?.cost ?? null,
        },
      }
    },
  }
}
