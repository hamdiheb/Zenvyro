import { metrics } from '@opentelemetry/api'
import { logger } from './logger.js'

// Application metrics. Without the OpenTelemetry SDK (telemetry.js not loaded: development, tests) the API
// returns no-op instruments, so these calls cost nothing.
// Attributes are kept to small fixed sets (queue, purpose, model, outcome): never a business, user or
// conversation id, which would create one time series per tenant or per chat.

const meter = metrics.getMeter('zenvyro')

const jobAttemptCounter = meter.createCounter('zenvyro.jobs.attempts', {
  description: 'Background job attempts, by queue and outcome (succeeded, obsolete, retry, failed, lease_lost)',
})
const jobAttemptDuration = meter.createHistogram('zenvyro.jobs.attempt.duration', {
  description: 'Time one job attempt took', unit: 's',
})
const aiCallCounter = meter.createCounter('zenvyro.ai.calls', {
  description: 'completeJson calls, by purpose, model tier, model and status',
})
const aiCallDuration = meter.createHistogram('zenvyro.ai.call.duration', {
  description: 'completeJson latency including retries, repair and model fallback', unit: 's',
})
const aiTokenCounter = meter.createCounter('zenvyro.ai.tokens', {
  description: 'Tokens used by AI calls, by purpose, model and direction (input, output)',
})
const aiCostCounter = meter.createCounter('zenvyro.ai.cost_usd', {
  description: 'Cost of AI calls in US dollars as the provider reports it, by purpose, tier and model',
})
const socketConnections = meter.createUpDownCounter('zenvyro.realtime.connections', {
  description: 'Open Socket.IO connections, by kind (staff, visitor)',
})
const conversationsStarted = meter.createCounter('zenvyro.chat.conversations.started', {
  description: 'Conversations created, by channel and the visitor\'s country (two-letter code, or unknown)',
})
const chatMessages = meter.createCounter('zenvyro.chat.messages', {
  description: 'Messages saved, by sender (customer, ai, agent)',
})
const autopilotOutcomes = meter.createCounter('zenvyro.autopilot.outcomes', {
  description: 'Autopilot decisions, by outcome (answered, escalated) and escalation code (none when answered)',
})
const rateLimitedRequests = meter.createCounter('zenvyro.http.rate_limited', {
  description: 'Requests refused with 429 by a rate limit, by rule',
})

// A request refused by the rate limit `rule` (#145), for example 'sign-in:ip'.
export function recordRateLimited(rule) {
  rateLimitedRequests.add(1, { rule })
}

const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/
const KNOWN_SENDER_TYPES = new Set(['customer', 'ai', 'agent'])

function toCountryAttribute(countryCode) {
  return COUNTRY_CODE_PATTERN.test(countryCode ?? '') ? countryCode : 'unknown'
}

// Counts what a committed write changed, from the events it hands to the realtime publisher. Only fixed,
// low-cardinality values are read: a country code, a channel, a sender type.
export function recordCommittedEvents(events) {
  for (const event of events ?? []) {
    if (event?.type === 'conversation.created') {
      conversationsStarted.add(1, {
        channel: event.conversation?.channel ?? 'unknown',
        country: toCountryAttribute(event.conversation?.origin?.countryCode),
      })
    } else if (event?.type === 'message.created') {
      const senderType = event.message?.sender_type
      chatMessages.add(1, { sender: KNOWN_SENDER_TYPES.has(senderType) ? senderType : 'other' })
    }
  }
}

// Wraps a realtime publisher so every committed event is also counted. Used by the API and the worker.
export function withEventMetrics(realtimePublisher) {
  return {
    ...realtimePublisher,
    publish(events) {
      try {
        recordCommittedEvents(events)
      } catch (error) {
        logger.warn('Recording event metrics failed:', error.message)
      }
      return realtimePublisher.publish(events)
    },
  }
}

// outcome: 'answered' or 'escalated'. code: the escalation policy's stable code (a fixed list).
export function recordAutopilotOutcome({ outcome, code }) {
  autopilotOutcomes.add(1, { outcome, code: code ?? 'none' })
}

export function recordJobAttempt({ queueName, outcome, durationMilliseconds }) {
  const attributes = { queue: queueName, outcome }
  jobAttemptCounter.add(1, attributes)
  jobAttemptDuration.record(durationMilliseconds / 1000, attributes)
}

export function recordAiCall({ purpose, task, modelTier, modelName, status, errorCode, latencyMilliseconds, inputTokens, outputTokens, costInUsd }) {
  const attributes = { purpose, task, tier: modelTier, model: modelName, status, error_code: errorCode ?? 'none' }
  aiCallCounter.add(1, attributes)
  aiCallDuration.record(latencyMilliseconds / 1000, attributes)
  if (typeof inputTokens === 'number') aiTokenCounter.add(inputTokens, { purpose, model: modelName, direction: 'input' })
  if (typeof outputTokens === 'number') aiTokenCounter.add(outputTokens, { purpose, model: modelName, direction: 'output' })
  if (typeof costInUsd === 'number') aiCostCounter.add(costInUsd, { purpose, tier: modelTier, model: modelName })
}

export function recordSocketConnected(kind) {
  socketConnections.add(1, { kind })
}

export function recordSocketDisconnected(kind) {
  socketConnections.add(-1, { kind })
}

// The connection pool of this process (#178): open, idle, and queries waiting for a connection.
// A steady waiting count above 0 means DATABASE_POOL_MAX is too low or queries are too slow.
export function registerDatabasePoolGauges(databasePool) {
  const connections = meter.createObservableGauge('zenvyro.db.pool.connections', {
    description: 'Database connections of this process, by state (idle or in use)',
  })
  const waitingRequests = meter.createObservableGauge('zenvyro.db.pool.waiting', {
    description: 'Queries waiting for a free database connection',
  })
  meter.addBatchObservableCallback((observer) => {
    observer.observe(connections, databasePool.idleCount, { state: 'idle' })
    observer.observe(connections, databasePool.totalCount - databasePool.idleCount, { state: 'used' })
    observer.observe(waitingRequests, databasePool.waitingCount)
  }, [connections, waitingRequests])
}

// Queue depth and the age of the oldest ready job, read from the jobs table at each metric export.
// Register it in one process only (the API), or the values are reported twice.
export function registerJobQueueGauges(pool) {
  const queuedJobs = meter.createObservableGauge('zenvyro.jobs.queued', {
    description: 'Jobs waiting in the queue (status queued)',
  })
  const readyJobAge = meter.createObservableGauge('zenvyro.jobs.oldest_ready_age', {
    description: 'Age of the oldest job that is ready to run but not claimed', unit: 's',
  })
  const runningJobs = meter.createObservableGauge('zenvyro.jobs.running', {
    description: 'Jobs being processed (status running)',
  })

  meter.addBatchObservableCallback(async (observer) => {
    try {
      const result = await pool.query(
        `SELECT queue_name,
                count(*) FILTER (WHERE status = 'queued') AS queued_count,
                count(*) FILTER (WHERE status = 'running') AS running_count,
                coalesce(extract(epoch FROM now() - min(run_at) FILTER (WHERE status = 'queued' AND run_at <= now())), 0)
                  AS oldest_ready_age_seconds
           FROM jobs
          WHERE status IN ('queued', 'running')
          GROUP BY queue_name`,
      )
      for (const row of result.rows) {
        const attributes = { queue: row.queue_name }
        observer.observe(queuedJobs, Number(row.queued_count), attributes)
        observer.observe(runningJobs, Number(row.running_count), attributes)
        observer.observe(readyJobAge, Number(row.oldest_ready_age_seconds), attributes)
      }
    } catch (error) {
      logger.warn('Reading job queue metrics failed:', error.message)
    }
  }, [queuedJobs, readyJobAge, runningJobs])
}
