import { jest } from '@jest/globals'
import { z } from 'zod'
import { toProviderJsonSchema } from '../../src/ai/structuredOutput.js'
import { createAiClient } from '../../src/ai/createAiClient.js'
import { createMockAdapter } from '../../src/ai/adapters/mockAdapter.js'
import { createOpenRouterAdapter } from '../../src/ai/adapters/openRouterAdapter.js'
import { AiProviderError, AI_ERROR_CODES } from '../../src/ai/aiProviderError.js'

const outputSchema = z.strictObject({ verdict: z.enum(['approve', 'reject']), score: z.int().min(0) })
const jsonSchema = toProviderJsonSchema(outputSchema)
const messages = [{ role: 'user', content: 'Review this draft' }]
const validReply = { value: { verdict: 'approve', score: 4 } }
const rateLimited = (retryAfterInMilliseconds = null) =>
  ({ error: new AiProviderError(AI_ERROR_CODES.rateLimited, 'slow down', { statusCode: 429, retryAfterInMilliseconds }) })
const serverError = () => ({ error: new AiProviderError(AI_ERROR_CODES.providerError, 'boom', { statusCode: 503 }) })

function buildClient({ script, modelNames = ['model-a'], recordRun, now, circuitBreaker, retry } = {}) {
  const adapter = createMockAdapter({ script })
  const sleeps = []
  const client = createAiClient({
    adapter,
    modelsByTask: { review: { standard: modelNames } },
    timeoutInMillisecondsByTask: { review: 1000 },
    retry: { maximumAttemptCount: 3, baseDelayInMilliseconds: 100, maximumDelayInMilliseconds: 5000, ...retry },
    circuitBreaker,
    recordRun,
    sleep: async (delay) => { sleeps.push(delay) },
    random: () => 1,
    ...(now ? { now } : {}),
  })
  return { adapter, client, sleeps }
}

const call = (client, extra = {}) =>
  client.completeJson({ purpose: 'draft_review', messages, outputSchema, task: 'review', modelTier: 'standard', ...extra })

describe('AI provider port (completeJson) with the mock adapter', () => {
  test('returns parsed output, usage, model name and latency', async () => {
    const { client } = buildClient({ script: [validReply] })
    const result = await call(client)
    expect(result.parsedOutput).toEqual({ verdict: 'approve', score: 4 })
    expect(result.usage).toEqual({ inputTokens: 10, outputTokens: 5, costInUsd: null })
    expect(result.modelName).toBe('model-a')
    expect(typeof result.latency).toBe('number')
  })

  test('uses the models of the business tier, and records the tier and the cost of all attempts (#214)', async () => {
    const runs = []
    const adapter = createMockAdapter({ script: [{ text: 'not json', costInUsd: 0.001 }, { ...validReply, costInUsd: 0.002 }] })
    const client = createAiClient({
      adapter,
      modelsByTask: { review: { economy: ['model-small'], standard: ['model-a'], premium: ['model-big'] } },
      timeoutInMillisecondsByTask: { review: 1000 },
      recordRun: async (run) => { runs.push(run) },
    })
    const result = await call(client, { modelTier: 'premium', audit: { businessId: 'business-1', promptVersion: 'v1' } })
    expect(result.modelName).toBe('model-big')
    expect(runs).toEqual([expect.objectContaining({ model: 'model-big', modelTier: 'premium' })])
    expect(runs[0].costInUsd).toBeCloseTo(0.003)
    await expect(call(client, { modelTier: 'gold' })).rejects.toThrow('No models for task "review" and model tier "gold"')
  })

  test('the default mock answer is built from the schema and is valid', async () => {
    const { client } = buildClient()
    const result = await call(client)
    expect(result.parsedOutput).toEqual({ verdict: 'approve', score: 0 })
  })

  test('times out a slow call and aborts it', async () => {
    const { client } = buildClient({ script: [{ delayInMilliseconds: 500, ...validReply }] })
    await expect(call(client, { timeoutInMilliseconds: 20 })).rejects.toMatchObject({ code: AI_ERROR_CODES.timeout })
  })

  test('stops a call when the caller aborts, without retrying or trying another model (#176)', async () => {
    const rows = []
    const { adapter, client } = buildClient({
      modelNames: ['model-a', 'model-b'],
      script: [{ delayInMilliseconds: 500, ...validReply }, validReply],
      recordRun: async (row) => { rows.push(row) },
    })
    const abortController = new AbortController()
    setTimeout(() => abortController.abort(), 20)
    const audit = { businessId: 'business-1', conversationId: null, promptVersion: 'v1' }

    await expect(call(client, { signal: abortController.signal, audit })).rejects.toMatchObject({ code: AI_ERROR_CODES.cancelled })
    expect(adapter.calls).toHaveLength(1)
    expect(rows).toEqual([expect.objectContaining({ status: 'failed', errorCode: AI_ERROR_CODES.cancelled })])
  })

  test('makes no call when the caller has already aborted', async () => {
    const { adapter, client } = buildClient({ script: [validReply] })
    await expect(call(client, { signal: AbortSignal.abort() })).rejects.toMatchObject({ code: AI_ERROR_CODES.cancelled })
    expect(adapter.calls).toHaveLength(0)
  })

  test('a cancelled call does not count against the model in the circuit breaker', async () => {
    const { client } = buildClient({
      script: [{ delayInMilliseconds: 500, ...validReply }, validReply],
      circuitBreaker: { failureThreshold: 1, cooldownInMilliseconds: 60_000 },
    })
    const abortController = new AbortController()
    setTimeout(() => abortController.abort(), 20)
    await expect(call(client, { signal: abortController.signal })).rejects.toMatchObject({ code: AI_ERROR_CODES.cancelled })
    await expect(call(client)).resolves.toMatchObject({ modelName: 'model-a' })
  })

  test('makes no provider call and writes no audit row when the budget refuses (#146)', async () => {
    const rows = []
    const adapter = createMockAdapter({ script: [validReply] })
    const client = createAiClient({
      adapter,
      modelsByTask: { review: { standard: ['model-a'] } },
      timeoutInMillisecondsByTask: { review: 1000 },
      recordRun: async (row) => { rows.push(row) },
      checkBudget: async ({ businessId }) => (businessId === 'over' ? { scope: 'business_day', message: 'Used up.' } : null),
    })
    const warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {})
    await expect(call(client, { audit: { businessId: 'over', promptVersion: 'v1' } })).rejects.toMatchObject({
      code: AI_ERROR_CODES.budgetExceeded,
      budgetScope: 'business_day',
      isRetryable: false,
    })
    warnSpy.mockRestore()
    expect(adapter.calls).toHaveLength(0)
    expect(rows).toHaveLength(0)

    await expect(call(client, { audit: { businessId: 'under', promptVersion: 'v1' } })).resolves.toMatchObject({ modelName: 'model-a' })
  })

  test('retries a 429 with backoff and respects Retry-After', async () => {
    const { adapter, client, sleeps } = buildClient({ script: [rateLimited(3000), serverError(), validReply] })
    const result = await call(client)
    expect(result.parsedOutput.verdict).toBe('approve')
    expect(adapter.calls).toHaveLength(3)
    // random() is 1: first wait is max(100, Retry-After 3000), second is the exponential backoff 200.
    expect(sleeps).toEqual([3000, 200])
  })

  test('does not retry an error a retry cannot fix', async () => {
    const badRequest = { error: new AiProviderError(AI_ERROR_CODES.badRequest, 'no', { statusCode: 400 }) }
    const { adapter, client } = buildClient({ script: [badRequest, validReply] })
    await expect(call(client)).rejects.toMatchObject({ code: AI_ERROR_CODES.badRequest })
    expect(adapter.calls).toHaveLength(1)
  })

  test('falls back to the second model when the first keeps failing', async () => {
    const { adapter, client } = buildClient({
      modelNames: ['model-a', 'model-b'],
      script: [rateLimited(), rateLimited(), rateLimited(), validReply],
    })
    const result = await call(client)
    expect(result.modelName).toBe('model-b')
    expect(adapter.calls.map((entry) => entry.model)).toEqual(['model-a', 'model-a', 'model-a', 'model-b'])
  })

  test('opens the circuit after repeated failures, skips the model, and tries it again after the cooldown', async () => {
    let clock = 0
    // model-a is down until the last call; model-b always answers with the default.
    let isModelADown = true
    const script = Array.from({ length: 20 }, () => (request) => (request.model === 'model-a' && isModelADown ? serverError() : undefined))
    const { adapter, client } = buildClient({
      modelNames: ['model-a', 'model-b'],
      script,
      circuitBreaker: { failureThreshold: 2, cooldownInMilliseconds: 1000 },
      now: () => clock,
    })

    await call(client) // model-a fails 3 times, model-b answers with the default
    await call(client) // model-a fails 3 times again: the circuit opens
    expect(client.circuitBreaker.isOpen('model-a')).toBe(true)

    const callsBefore = adapter.calls.length
    await call(client)
    expect(adapter.calls.slice(callsBefore).map((entry) => entry.model)).toEqual(['model-b'])

    clock = 1500
    isModelADown = false
    await call(client) // half-open: model-a gets one trial call, which succeeds with the default answer
    expect(adapter.calls.at(-1).model).toBe('model-a')
    expect(client.circuitBreaker.isOpen('model-a')).toBe(false)
  })

  test('fails with circuit_open when every circuit is open', async () => {
    const { client } = buildClient({
      script: Array.from({ length: 3 }, serverError),
      circuitBreaker: { failureThreshold: 1, cooldownInMilliseconds: 60000 },
      now: () => 0,
    })
    await expect(call(client)).rejects.toMatchObject({ code: AI_ERROR_CODES.providerError })
    await expect(call(client)).rejects.toMatchObject({ code: AI_ERROR_CODES.circuitOpen })
  })

  test('invalid JSON: one repair attempt that shows the problem, then fail', async () => {
    const { adapter, client } = buildClient({ script: [{ text: 'not json' }, { value: { verdict: 'maybe', score: 1 } }] })
    await expect(call(client)).rejects.toMatchObject({ code: AI_ERROR_CODES.invalidOutput })
    expect(adapter.calls).toHaveLength(2)
    const repairMessages = adapter.calls[1].messages
    expect(repairMessages.at(-2)).toEqual({ role: 'assistant', content: 'not json' })
    expect(repairMessages.at(-1).content).toMatch(/not valid JSON/)
  })

  test('invalid JSON that the repair attempt fixes succeeds, and usage covers both calls', async () => {
    const { client } = buildClient({ script: [{ value: { verdict: 'approve' } }, validReply] })
    const result = await call(client)
    expect(result.parsedOutput).toEqual({ verdict: 'approve', score: 4 })
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 10, costInUsd: null })
  })

  test('a model that returns unusable output hands over to the next model', async () => {
    const { client } = buildClient({
      modelNames: ['model-a', 'model-b'],
      script: [{ text: 'x' }, { text: 'y' }, validReply],
    })
    const result = await call(client)
    expect(result.modelName).toBe('model-b')
  })

  test('accepts JSON wrapped in a code fence', async () => {
    const { client } = buildClient({ script: [{ text: '```json\n{"verdict":"reject","score":1}\n```' }] })
    expect((await call(client)).parsedOutput.verdict).toBe('reject')
  })

  describe('ai_runs audit', () => {
    const audit = { businessId: 'business-1', conversationId: 'conversation-1', promptVersion: 'v1' }

    test('writes one succeeded row per call with attempts, tokens and payloads', async () => {
      const rows = []
      const { client } = buildClient({ script: [rateLimited(), validReply], recordRun: async (row) => { rows.push(row) } })
      await call(client, { audit })
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        businessId: 'business-1',
        conversationId: 'conversation-1',
        purpose: 'draft_review',
        status: 'succeeded',
        provider: 'mock',
        model: 'model-a',
        promptVersion: 'v1',
        attempts: 2,
        inputTokens: 10,
        outputTokens: 5,
        errorCode: null,
        responsePayload: { verdict: 'approve', score: 4 },
      })
    })

    test('writes one failed row with the error code', async () => {
      const rows = []
      const { client } = buildClient({ script: [{ text: 'x' }, { text: 'y' }], recordRun: async (row) => { rows.push(row) } })
      await expect(call(client, { audit })).rejects.toThrow()
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({ status: 'failed', errorCode: AI_ERROR_CODES.invalidOutput, attempts: 2 })
    })

    test('requires audit data, and a failing audit write does not fail the call', async () => {
      const { client } = buildClient({ recordRun: async () => { throw new Error('db down') } })
      await expect(call(client)).rejects.toThrow(TypeError)
      const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {})
      await expect(call(client, { audit })).resolves.toMatchObject({ modelName: 'model-a' })
      errorSpy.mockRestore()
    })
  })
})

describe('OpenRouter adapter', () => {
  const baseRequest = { model: 'vendor/model', messages, jsonSchema, signal: undefined }
  const respond = (status, body, headers = {}) => async () => ({
    status,
    ok: status >= 200 && status < 300, // eslint-disable-line id-length
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: async () => body,
  })

  test('sends a strict JSON schema request that opts out of provider data collection', async () => {
    let sent
    const adapter = createOpenRouterAdapter({
      apiKey: 'key',
      baseUrl: 'https://openrouter.test/api/v1',
      fetchFunction: async (url, options) => {
        sent = { url, options, body: JSON.parse(options.body) }
        return respond(200, { choices: [{ message: { content: '{"a":1}' } }], usage: { prompt_tokens: 7, completion_tokens: 3, cost: 0.0021 } })()
      },
    })
    const result = await adapter.complete(baseRequest)
    expect(sent.url).toBe('https://openrouter.test/api/v1/chat/completions')
    expect(sent.options.headers.Authorization).toBe('Bearer key')
    expect(sent.body.response_format.json_schema.strict).toBe(true)
    expect(sent.body.provider.data_collection).toBe('deny')
    expect(result).toEqual({ rawText: '{"a":1}', usage: { inputTokens: 7, outputTokens: 3, costInUsd: 0.0021 } })
  })

  test.each([
    [429, AI_ERROR_CODES.rateLimited, true],
    [503, AI_ERROR_CODES.providerError, true],
    [400, AI_ERROR_CODES.badRequest, false],
  ])('maps HTTP %i to %s (retryable: %s)', async (status, code, isRetryable) => {
    const adapter = createOpenRouterAdapter({ apiKey: 'key', baseUrl: 'https://x.test', fetchFunction: respond(status, {}, { 'retry-after': '2' }) })
    await expect(adapter.complete(baseRequest)).rejects.toMatchObject({ code, isRetryable })
  })

  test('reads Retry-After in seconds', async () => {
    const adapter = createOpenRouterAdapter({ apiKey: 'key', baseUrl: 'https://x.test', fetchFunction: respond(429, {}, { 'retry-after': '2' }) })
    await expect(adapter.complete(baseRequest)).rejects.toMatchObject({ retryAfterInMilliseconds: 2000 })
  })

  test('a network failure is retryable and a missing key is not', async () => {
    const failing = createOpenRouterAdapter({ apiKey: 'key', baseUrl: 'https://x.test', fetchFunction: async () => { throw new Error('ECONNRESET') } })
    await expect(failing.complete(baseRequest)).rejects.toMatchObject({ code: AI_ERROR_CODES.networkError, isRetryable: true })
    const unconfigured = createOpenRouterAdapter({ apiKey: '', baseUrl: 'https://x.test' })
    await expect(unconfigured.complete(baseRequest)).rejects.toMatchObject({ code: AI_ERROR_CODES.notConfigured, isRetryable: false })
  })
})
