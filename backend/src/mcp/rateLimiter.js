// A sliding-window rate limiter kept in memory: at most `maximumRequests` per `windowMilliseconds` for each key
// (here, the caller's IP). The MCP server runs as one process, so memory is enough. `now` is injectable for tests.
export function createRateLimiter({ maximumRequests, windowMilliseconds, now = Date.now }) {
  const requestTimesByKey = new Map()
  let lastSweepAt = now()

  // Drops keys whose requests are all outside the window, so the map cannot grow forever.
  function sweep(currentTime) {
    if (currentTime - lastSweepAt < windowMilliseconds) {
      return
    }
    lastSweepAt = currentTime
    for (const [key, times] of requestTimesByKey) {
      if (times[times.length - 1] <= currentTime - windowMilliseconds) {
        requestTimesByKey.delete(key)
      }
    }
  }

  // Returns { allowed: true } and counts the request, or { allowed: false, retryAfterSeconds } without counting it.
  function consume(key) {
    const currentTime = now()
    sweep(currentTime)
    const windowStart = currentTime - windowMilliseconds
    const times = (requestTimesByKey.get(key) ?? []).filter((time) => time > windowStart)
    if (times.length >= maximumRequests) {
      requestTimesByKey.set(key, times)
      const retryAfterMilliseconds = times[0] + windowMilliseconds - currentTime
      return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil(retryAfterMilliseconds / 1000)) }
    }
    times.push(currentTime)
    requestTimesByKey.set(key, times)
    return { allowed: true }
  }

  return { consume }
}
