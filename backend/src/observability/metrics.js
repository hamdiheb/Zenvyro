import { metrics } from '@opentelemetry/api'
import { logger } from './logger.js'

// Application metrics. Without the OpenTelemetry SDK (telemetry.js not loaded: development, tests) the API
// returns no-op instruments, so these calls cost nothing.
// Attributes are kept to small fixed sets (queue, purpose, model, outcome): never a business, user or
// conversation id, which would create one time series per tenant or per chat.

const meter = metrics.getMeter('zenvyro')

const jobAttemptCounter = meter.createCounter('zenvyro.jobs.attempts', {
  description: 'Background job attempts, by queue and outcome (succeeded, retry, failed, lease_lost)',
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
const socketConnections = meter.createUpDownCounter('zenvyro.realtime.connections', {
  description: 'Open Socket.IO connections, by kind (staff, visitor)',
})

export function recordJobAttempt({ queueName, outcome, durationMilliseconds }) {
  const attributes = { queue: queueName, outcome }
  jobAttemptCounter.add(1, attributes)
  jobAttemptDuration.record(durationMilliseconds / 1000, attributes)
}

export function recordAiCall({ purpose, modelTier, modelName, status, errorCode, latencyMilliseconds, inputTokens, outputTokens }) {
  const attributes = { purpose, tier: modelTier, model: modelName, status, error_code: errorCode ?? 'none' }
  aiCallCounter.add(1, attributes)
  aiCallDuration.record(latencyMilliseconds / 1000, attributes)
  if (typeof inputTokens === 'number') aiTokenCounter.add(inputTokens, { purpose, model: modelName, direction: 'input' })
  if (typeof outputTokens === 'number') aiTokenCounter.add(outputTokens, { purpose, model: modelName, direction: 'output' })
}

export function recordSocketConnected(kind) {
  socketConnections.add(1, { kind })
}

export function recordSocketDisconnected(kind) {
  socketConnections.add(-1, { kind })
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
