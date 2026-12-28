import { environmentConfig } from '../config/environmentConfig.js'
import { pool } from '../db/databasePool.js'
import { createConfiguredAiClient } from '../ai/aiClient.js'
import { createRuleEnforcement } from '../enforcement/index.js'
import { getActiveConfigForBusiness, getConfigVersionForBusiness } from '../services/businessConfigService.js'
import { retrieveKnowledgeArticles } from '../autopilot/knowledgeRetrieval.js'
import { createJobHandlers } from '../jobs/jobHandlers.js'
import { createJobWorker } from '../jobs/jobWorker.js'
import { createSocketRealtimePublisher } from '../realtime/realtimePublisher.js'
import { withEventMetrics } from '../observability/metrics.js'

// The composition root (#184, docs/adr/0007): the one place that puts the application together. The API
// (server.js) and the worker (worker.js) both start from it, so a job behaves the same in either process.
//
// Building a container opens no connection and calls no provider: the pool connects on its first query.
//
// Every part can be replaced, for tests:
//   config     the settings, environmentConfig by default
//   aiClient   { completeJson }, instead of the provider in config.aiConfig
//   now        the clock of the jobs that depend on the time
//
// The pool is not replaceable: services and runInTransaction use the shared one, and a job that read from one
// database and wrote to another would be worse than a global.
export function createContainer({
  config = environmentConfig,
  aiClient = createConfiguredAiClient({ aiConfig: config.aiConfig, pool }),
  now = Date.now,
} = {}) {
  const { completeJson } = aiClient
  const ruleEnforcement = createRuleEnforcement({
    completeJson,
    getConfigVersion: getConfigVersionForBusiness,
    getActiveConfig: getActiveConfigForBusiness,
  })

  const buildJobHandlers = ({ realtimePublisher }) =>
    createJobHandlers({
      completeJson,
      reviewText: ruleEnforcement.reviewText,
      getActiveConfig: getActiveConfigForBusiness,
      retrieveKnowledge: retrieveKnowledgeArticles,
      realtimePublisher,
      now,
    })

  return Object.freeze({
    config,
    pool,
    aiClient,
    ruleEnforcement,

    // Every committed event is also counted for Grafana (conversations started, messages by sender).
    createRealtimePublisher: (socketServer) => withEventMetrics(createSocketRealtimePublisher(socketServer)),

    createJobHandlers: buildJobHandlers,

    // Not started yet: the caller awaits start().
    createWorker: ({ realtimePublisher }) =>
      createJobWorker({
        pool,
        connectionString: config.databaseUrl,
        ssl: config.databasePool.ssl,
        handlers: buildJobHandlers({ realtimePublisher }),
      }),
  })
}
