// Retries a call on the failures a retry can fix (429, 5xx, network: error.isRetryable), and nothing else.
// Waits with exponential backoff and full jitter, but never less than the provider's Retry-After.
// `onAttempt` is called once per provider call so the caller can count attempts for ai_runs.
export function withRetry(
  adapter,
  { maximumAttemptCount = 3, baseDelayInMilliseconds = 500, maximumDelayInMilliseconds = 10000, sleep, random = Math.random, onAttempt },
) {
  return {
    ...adapter,
    async complete(request) {
      for (let attemptNumber = 1; ; attemptNumber += 1) {
        onAttempt?.()
        try {
          return await adapter.complete(request)
        } catch (error) {
          if (!error.isRetryable || attemptNumber >= maximumAttemptCount || request.signal?.aborted) throw error
          const backoff = random() * Math.min(maximumDelayInMilliseconds, baseDelayInMilliseconds * 2 ** (attemptNumber - 1))
          const retryAfter = Math.min(error.retryAfterInMilliseconds ?? 0, maximumDelayInMilliseconds)
          await sleep(Math.max(backoff, retryAfter))
          if (request.signal?.aborted) throw error
        }
      }
    },
  }
}
