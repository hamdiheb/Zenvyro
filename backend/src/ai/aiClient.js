import { environmentConfig } from '../config/environmentConfig.js'
import { pool } from '../db/databasePool.js'
import { insertAiRun } from '../repositories/aiRunsRepository.js'
import { createOpenRouterAdapter } from './adapters/openRouterAdapter.js'
import { createMockAdapter } from './adapters/mockAdapter.js'
import { createAiClient } from './createAiClient.js'
import { createAiBudget } from './aiBudget.js'

// The one entry point for business code: `import { completeJson } from '../ai/aiClient.js'`.
// Nothing outside src/ai may import an adapter (tests/unit/aiBoundary.test.js checks it).
// Which provider runs is decided by AI_PROVIDER (openrouter, or mock for development and Jest).

const { aiConfig } = environmentConfig

const adapter = aiConfig.provider === 'openrouter'
  ? createOpenRouterAdapter({ apiKey: aiConfig.openRouterApiKey, baseUrl: aiConfig.openRouterBaseUrl })
  : createMockAdapter()

export const aiClient = createAiClient({
  adapter,
  modelsByTask: aiConfig.modelsByTask,
  timeoutInMillisecondsByTask: aiConfig.timeoutInMillisecondsByTask,
  retry: aiConfig.retry,
  circuitBreaker: aiConfig.circuitBreaker,
  recordRun: (run) => insertAiRun(pool, run),
  checkBudget: createAiBudget({ pool, limits: aiConfig.budget }).checkBudget,
})

export const { completeJson } = aiClient
