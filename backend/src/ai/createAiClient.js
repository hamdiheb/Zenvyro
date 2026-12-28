import { AiProviderError, AI_ERROR_CODES } from './aiProviderError.js'
import { parseModelOutput, toProviderJsonSchema } from './structuredOutput.js'
import { withTimeout } from './decorators/withTimeout.js'
import { withRetry } from './decorators/withRetry.js'
import { createCircuitBreaker } from './decorators/circuitBreaker.js'
import { logger } from '../observability/logger.js'
import { recordAiCall } from '../observability/metrics.js'

// Builds completeJson, the AI provider port:
//
//   completeJson({ purpose, task, modelTier, messages, outputSchema, timeoutInMilliseconds, audit, signal })
// outputSchema is a zod schema (structuredOutput.js).
//     -> { parsedOutput, usage: { inputTokens, outputTokens, costInUsd }, modelName, latency, aiRunId }
//
// aiRunId is the id of the ai_runs row written for the call (null when no recordRun is given, or when writing
// the row failed), so a caller can link its own result to the audit row.
//
// task ('review', 'reply' or 'summary') and modelTier (the business's setting: economy, standard or premium, #214;
// standard when a config snapshot has none) pick the chain of models. For each model of the chain, in order: skip it if its circuit is open, else call it with a timeout and
// retries (429, 5xx, network only). If the reply is not valid JSON for the schema, ask the same model once
// to repair it, then fail that model. A failed model hands over to the next one in the chain.
// When every model failed, throws an AiProviderError.
// signal (optional): the caller's AbortSignal. When it aborts, the call in flight is aborted, no other model is
// tried, and completeJson throws an AiProviderError with code `cancelled` (#176).
//
// checkBudget (optional, #146): ({ businessId }) -> null or { scope, message }. Asked before any provider call;
// a refusal throws an AiProviderError with code `budget_exceeded`, writes no ai_runs row (so refusals do not
// extend the limit) and is counted in metrics with status `refused`.
//
// audit ({ businessId, conversationId, promptVersion, configVersionId, retrievedArticleIds }) is written to
// ai_runs through recordRun, one row per completeJson call, for a success and for a failure. It is required
// when recordRun is given.

const PURPOSE_TO_ERROR_PREFIX = 'AI call'

export function createAiClient({
  adapter,
  modelsByTask,
  timeoutInMillisecondsByTask,
  retry = {},
  circuitBreaker = {},
  recordRun,
  checkBudget,
  sleep = (delay) => new Promise((resolve) => setTimeout(resolve, delay)),
  random = Math.random,
  now = Date.now,
}) {
  const breaker = createCircuitBreaker({ ...circuitBreaker, now })

  async function callModelWithRepair({ modelName, messages, outputSchema, jsonSchema, timeoutInMilliseconds, counters, signal }) {
    const resilientAdapter = withTimeout(
      withRetry(adapter, { ...retry, sleep, random, onAttempt: () => { counters.attempts += 1 } }),
    )
    const request = { model: modelName, jsonSchema, timeoutInMilliseconds, signal }

    const firstReply = await resilientAdapter.complete({ ...request, messages })
    addUsage(counters, firstReply.usage)
    const firstResult = parseModelOutput(firstReply.rawText, outputSchema)
    if (!('problem' in firstResult)) return firstResult.parsedOutput

    // One repair attempt: show the model its own reply and what was wrong with it.
    const repairMessages = [
      ...messages,
      { role: 'assistant', content: firstReply.rawText },
      {
        role: 'user',
        content: `Your reply was rejected: ${firstResult.problem}. Reply again with only JSON that matches the schema.`,
      },
    ]
    const secondReply = await resilientAdapter.complete({ ...request, messages: repairMessages })
    addUsage(counters, secondReply.usage)
    const secondResult = parseModelOutput(secondReply.rawText, outputSchema)
    if ('problem' in secondResult) {
      throw new AiProviderError(AI_ERROR_CODES.invalidOutput, `Invalid output after one repair attempt: ${secondResult.problem}`)
    }
    return secondResult.parsedOutput
  }

  async function completeJson({
    purpose, task, modelTier = 'standard', messages, outputSchema, timeoutInMilliseconds, audit, signal,
  }) {
    const modelNames = modelsByTask[task]?.[modelTier]
    if (!modelNames) throw new TypeError(`No models for task "${task}" and model tier "${modelTier}"`)
    if (recordRun && !audit?.businessId) throw new TypeError(`${PURPOSE_TO_ERROR_PREFIX} "${purpose}" needs audit.businessId`)
    if (recordRun && !audit?.promptVersion) throw new TypeError(`${PURPOSE_TO_ERROR_PREFIX} "${purpose}" needs audit.promptVersion`)

    if (checkBudget && audit?.businessId) {
      const refusal = await checkBudget({ businessId: audit.businessId })
      if (refusal) {
        recordAiCall({ purpose, task, modelTier, modelName: 'none', status: 'refused', errorCode: AI_ERROR_CODES.budgetExceeded, latencyMilliseconds: 0 })
        logger.warn(`AI call refused for business ${audit.businessId}: ${refusal.scope}`)
        throw new AiProviderError(AI_ERROR_CODES.budgetExceeded, refusal.message, { budgetScope: refusal.scope })
      }
    }

    const jsonSchema = toProviderJsonSchema(outputSchema)
    const effectiveTimeout = timeoutInMilliseconds ?? timeoutInMillisecondsByTask[task]
    const counters = { attempts: 0, inputTokens: null, outputTokens: null, costInUsd: null }
    const startedAt = now()
    let lastError = null
    let lastModelName = modelNames[0] ?? 'none'

    for (const modelName of modelNames) {
      if (signal?.aborted) {
        lastError = new AiProviderError(AI_ERROR_CODES.cancelled, 'The AI call was cancelled by its caller')
        break
      }
      if (!breaker.allowsCall(modelName)) {
        lastError = new AiProviderError(AI_ERROR_CODES.circuitOpen, `The circuit for ${modelName} is open`)
        continue
      }
      lastModelName = modelName
      try {
        const parsedOutput = await callModelWithRepair({ modelName, messages, outputSchema, jsonSchema, timeoutInMilliseconds: effectiveTimeout, counters, signal })
        breaker.recordSuccess(modelName)
        const latency = now() - startedAt
        const usage = { inputTokens: counters.inputTokens, outputTokens: counters.outputTokens, costInUsd: counters.costInUsd }
        const aiRunId = await writeRun({ status: 'succeeded', modelName, latency, counters, responsePayload: parsedOutput })
        return { parsedOutput, usage, modelName, latency, aiRunId }
      } catch (error) {
        lastError = error instanceof AiProviderError ? error : new AiProviderError(AI_ERROR_CODES.providerError, error.message, { cause: error })
        // Bad output, a bad request or a cancellation says nothing about the model's health; availability
        // failures do.
        if (
          lastError.code === AI_ERROR_CODES.invalidOutput ||
          lastError.code === AI_ERROR_CODES.badRequest ||
          lastError.code === AI_ERROR_CODES.cancelled
        ) {
          breaker.releaseTrial(modelName)
        } else {
          breaker.recordFailure(modelName)
        }
        if (lastError.code === AI_ERROR_CODES.cancelled) {
          break
        }
      }
    }

    const failure = lastError ?? new AiProviderError(AI_ERROR_CODES.notConfigured, `No model is configured for task ${task}, tier ${modelTier}`)
    await writeRun({ status: 'failed', modelName: lastModelName, latency: now() - startedAt, counters, errorCode: failure.code })
    throw failure

    async function writeRun({ status, modelName, latency, counters: runCounters, errorCode = null, responsePayload = null }) {
      recordAiCall({
        purpose,
        task,
        modelTier,
        modelName,
        status,
        errorCode,
        latencyMilliseconds: latency,
        inputTokens: runCounters.inputTokens,
        outputTokens: runCounters.outputTokens,
        costInUsd: runCounters.costInUsd,
      })
      if (!recordRun) return null
      try {
        const recordedRunId = await recordRun({
          businessId: audit.businessId,
          conversationId: audit.conversationId ?? null,
          purpose,
          modelTier,
          status,
          provider: adapter.providerName,
          model: modelName,
          promptVersion: audit.promptVersion,
          configVersionId: audit.configVersionId ?? null,
          retrievedArticleIds: audit.retrievedArticleIds ?? [],
          inputTokens: runCounters.inputTokens,
          outputTokens: runCounters.outputTokens,
          costInUsd: runCounters.costInUsd,
          latencyInMilliseconds: latency,
          attempts: Math.max(1, runCounters.attempts),
          errorCode,
          requestPayload: { messages, jsonSchema },
          responsePayload,
        })
        return recordedRunId ?? null
      } catch (error) {
        // The audit row must never turn a good AI answer into a failure.
        logger.error('Writing the ai_runs row failed:', error.message)
        return null
      }
    }
  }

  return { completeJson, circuitBreaker: breaker }
}

function addUsage(counters, usage) {
  if (typeof usage?.inputTokens === 'number') counters.inputTokens = (counters.inputTokens ?? 0) + usage.inputTokens
  if (typeof usage?.outputTokens === 'number') counters.outputTokens = (counters.outputTokens ?? 0) + usage.outputTokens
  if (typeof usage?.costInUsd === 'number') counters.costInUsd = (counters.costInUsd ?? 0) + usage.costInUsd
}
