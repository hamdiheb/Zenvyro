// A small in-memory limit for one client: `capacity` actions at once, then `refillPerSecond` more each second.
export function createTokenBucket({ capacity, refillPerSecond, readTime = Date.now }) {
  let tokenCount = capacity
  let lastRefillAt = readTime()

  return {
    // Takes one token. False: over the limit, do not do the work.
    tryTake() {
      const now = readTime()
      tokenCount = Math.min(capacity, tokenCount + (Math.max(0, now - lastRefillAt) / 1000) * refillPerSecond)
      lastRefillAt = now
      if (tokenCount < 1) {
        return false
      }
      tokenCount -= 1
      return true
    },
  }
}
