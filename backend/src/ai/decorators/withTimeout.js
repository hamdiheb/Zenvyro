import { AiProviderError, AI_ERROR_CODES } from '../aiProviderError.js'

function cancelledError() {
  return new AiProviderError(AI_ERROR_CODES.cancelled, 'The AI call was cancelled by its caller')
}

// Wraps an adapter so one call fails with a `timeout` error after timeoutInMilliseconds, and the
// underlying request is aborted through the signal.
// request.signal (optional) is the caller's own signal, for example a job that timed out (#176): when it
// aborts, the request is aborted at once and the call fails with a `cancelled` error.
export function withTimeout(adapter) {
  return {
    ...adapter,
    async complete(request) {
      const callerSignal = request.signal
      if (callerSignal?.aborted) {
        throw cancelledError()
      }
      const abortController = new AbortController()
      let timer
      let removeCallerListener = () => {}
      const stopPromise = new Promise((_resolve, reject) => {
        timer = setTimeout(() => {
          abortController.abort()
          reject(new AiProviderError(AI_ERROR_CODES.timeout, `The AI call took longer than ${request.timeoutInMilliseconds} ms`))
        }, request.timeoutInMilliseconds)
        if (callerSignal) {
          const onCallerAbort = () => {
            abortController.abort()
            reject(cancelledError())
          }
          callerSignal.addEventListener('abort', onCallerAbort, { once: true })
          removeCallerListener = () => callerSignal.removeEventListener('abort', onCallerAbort)
        }
      })
      try {
        return await Promise.race([
          adapter.complete({ ...request, signal: abortController.signal }),
          stopPromise,
        ])
      } finally {
        clearTimeout(timer)
        removeCallerListener()
      }
    },
  }
}
