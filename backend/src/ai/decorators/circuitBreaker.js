// One circuit per model. After `failureThreshold` failures in a row the circuit opens and calls to that
// model are skipped for `cooldownInMilliseconds`. After the cooldown one trial call is let through
// (half-open): success closes the circuit, failure opens it again.
export function createCircuitBreaker({ failureThreshold = 5, cooldownInMilliseconds = 30000, now = Date.now } = {}) {
  const circuits = new Map()

  function circuitFor(key) {
    if (!circuits.has(key)) circuits.set(key, { consecutiveFailures: 0, openedAt: null, isTrialRunning: false })
    return circuits.get(key)
  }

  return {
    // True when a call may go ahead. Claims the single half-open trial when the cooldown has passed.
    allowsCall(key) {
      const circuit = circuitFor(key)
      if (circuit.openedAt === null) return true
      if (now() - circuit.openedAt < cooldownInMilliseconds || circuit.isTrialRunning) return false
      circuit.isTrialRunning = true
      return true
    },
    recordSuccess(key) {
      Object.assign(circuitFor(key), { consecutiveFailures: 0, openedAt: null, isTrialRunning: false })
    },
    recordFailure(key) {
      const circuit = circuitFor(key)
      circuit.consecutiveFailures += 1
      circuit.isTrialRunning = false
      if (circuit.consecutiveFailures >= failureThreshold) circuit.openedAt = now()
    },
    // A call that ended for a reason that says nothing about the model's health (bad output, bad request).
    releaseTrial(key) {
      circuitFor(key).isTrialRunning = false
    },
    isOpen(key) {
      return circuitFor(key).openedAt !== null
    },
  }
}
