import '../src/config/loadProjectEnvironmentFile.js'
import { createAiClient } from '../src/ai/createAiClient.js'
import { createOpenRouterAdapter } from '../src/ai/adapters/openRouterAdapter.js'
import { goldenData, createGoldenEnforcement, reviewGoldenCase, expectVerdictToMatchGoldenCase } from '../tests/golden/runGoldenCase.js'

// The golden set against real models (npm run test:ai-live). It costs tokens, so it never runs in CI.
// Needs OPENROUTER_API_KEY; the models are AI_MODELS_REVIEW, else OPENROUTER_MODEL. Writes no ai_runs rows.
const apiKey = process.env.OPENROUTER_API_KEY
const modelNames = (process.env.AI_MODELS_REVIEW ?? process.env.OPENROUTER_MODEL ?? '')
  .split(',')
  .map((name) => name.trim())
  .filter(Boolean)

if (!apiKey || modelNames.length === 0) {
  throw new Error('test:ai-live needs OPENROUTER_API_KEY and AI_MODELS_REVIEW or OPENROUTER_MODEL.')
}

const client = createAiClient({
  adapter: createOpenRouterAdapter({ apiKey, baseUrl: process.env.OPENROUTER_BASE_URL ?? 'https://openrouter.ai/api/v1' }),
  modelsByTask: { review: { standard: modelNames } },
  timeoutInMillisecondsByTask: { review: 60000 },
  retry: { maximumAttemptCount: 3, baseDelayInMilliseconds: 1000, maximumDelayInMilliseconds: 10000 },
})
const enforcement = createGoldenEnforcement(client.completeJson)

describe('rule enforcement golden set (live models)', () => {
  test.each(goldenData.cases.map((goldenCase) => [goldenCase.name, goldenCase]))('%s', async (_name, goldenCase) => {
    const verdict = await reviewGoldenCase(enforcement, goldenCase)
    expectVerdictToMatchGoldenCase(verdict, goldenCase)
  }, 120000)
})
