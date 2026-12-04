import { AiProviderError, AI_ERROR_CODES } from '../aiProviderError.js'

// Wraps an adapter so one call fails with a `timeout` error after timeoutInMilliseconds, and the
// underlying request is aborted through the signal.
export function withTimeout(adapter) {
  return {
    ...adapter,
    async complete(request) {
      const abortController = new AbortController()
      let timer
      const timeoutPromise = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
          abortController.abort()
          reject(new AiProviderError(AI_ERROR_CODES.timeout, `The AI call took longer than ${request.timeoutInMilliseconds} ms`))
        }, request.timeoutInMilliseconds)
      })
      try {
        return await Promise.race([
          adapter.complete({ ...request, signal: abortController.signal }),
          timeoutPromise,
        ])
      } finally {
        clearTimeout(timer)
      }
    },
  }
}
