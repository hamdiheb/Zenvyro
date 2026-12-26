import { createAiClient } from '../../src/ai/createAiClient.js'
import { createMockAdapter } from '../../src/ai/adapters/mockAdapter.js'
import { goldenData, createGoldenEnforcement, reviewGoldenCase, expectVerdictToMatchGoldenCase } from '../golden/runGoldenCase.js'

// The golden set on the mock: each case's scripted model answer goes through the whole enforcement pipeline.
// The same cases run against live models with `npm run test:ai-live` before any prompt or model change ships.
describe('rule enforcement golden set (mock)', () => {
  test.each(goldenData.cases.map((goldenCase) => [goldenCase.name, goldenCase]))('%s', async (_name, goldenCase) => {
    const client = createAiClient({
      adapter: createMockAdapter({ script: [{ value: goldenCase.mockReply }] }),
      modelsByTask: { review: { standard: ['mock-review'] } },
      timeoutInMillisecondsByTask: { review: 1000 },
    })
    const verdict = await reviewGoldenCase(createGoldenEnforcement(client.completeJson), goldenCase)
    expectVerdictToMatchGoldenCase(verdict, goldenCase)
  })
})
