import { AiProviderError } from '../aiProviderError.js'

// A deterministic AI provider for Jest tests and offline development. It never touches the network.
//
// By default it answers every call with a value built from the JSON schema (strings 'mock', numbers 0,
// first enum option, and so on). A test scripts behaviour per call with `script`, a list used in order:
//   { text: '{"a":1}' }              answer with this raw text
//   { value: { a: 1 } }              answer with this value as JSON
//   { error: new AiProviderError(...) } fail
//   { delayInMilliseconds: 50, ... } wait first (aborts with the signal)
//   a function (call) => one of the above
// Add costInUsd to a step to report a cost.
// When the script is used up, the default answer is given. Every call is recorded in `calls`.

export function buildValueFromSchema(schema) {
  if (!schema) return null
  if (schema.enum) return schema.enum[0]
  const type = Array.isArray(schema.type) ? schema.type[0] : schema.type
  if (type === 'object') {
    return Object.fromEntries(
      Object.entries(schema.properties ?? {}).map(([name, propertySchema]) => [name, buildValueFromSchema(propertySchema)]),
    )
  }
  if (type === 'array') return []
  if (type === 'string') return 'mock'
  if (type === 'number' || type === 'integer') return schema.minimum ?? 0
  if (type === 'boolean') return false
  return null
}

function waitUnlessAborted(delayInMilliseconds, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, delayInMilliseconds)
    signal?.addEventListener('abort', () => {
      clearTimeout(timer)
      reject(new Error('aborted'))
    }, { once: true })
  })
}

export function createMockAdapter({ script = [] } = {}) {
  const remainingSteps = [...script]
  const calls = []

  return {
    providerName: 'mock',
    calls,
    async complete({ model, messages, jsonSchema, signal }) {
      const call = { model, messages, jsonSchema }
      calls.push(call)

      const nextStep = remainingSteps.shift()
      const step = typeof nextStep === 'function' ? nextStep(call) : nextStep
      if (step?.delayInMilliseconds) await waitUnlessAborted(step.delayInMilliseconds, signal)
      if (step?.error) throw step.error instanceof Error ? step.error : new AiProviderError('provider_error', 'mock failure')

      const rawText = step?.text ?? JSON.stringify(step?.value ?? buildValueFromSchema(jsonSchema))
      return { rawText, usage: { inputTokens: 10, outputTokens: 5, costInUsd: step?.costInUsd ?? null } }
    },
  }
}
