import { useCallback, useMemo, useRef } from 'react'

// Gives each message a clientMessageId and reuses it when the same text is sent again to the same
// conversation after a failure. The server answers a repeat with the message it already saved, so a send
// that timed out but did reach the server is never saved twice (#34).
//
// Call idFor(scope, text) before posting and clear() once the post succeeds. scope is the conversation
// (or session) the message goes to, so the same text in another conversation gets a new id.
export function usePendingClientMessageId() {
  const pendingRef = useRef(null)

  const idFor = useCallback((scope, text) => {
    const pending = pendingRef.current
    if (pending && pending.scope === scope && pending.text === text) {
      return pending.id
    }
    // randomUUID needs a secure context (https or localhost). Without it the message is sent without an id,
    // which works as before, just without the duplicate protection.
    const id = globalThis.crypto?.randomUUID?.() ?? null
    pendingRef.current = id ? { scope, text, id } : null
    return id
  }, [])

  const clear = useCallback(() => {
    pendingRef.current = null
  }, [])

  // One stable object, so callers can list it in their hook dependencies.
  return useMemo(() => ({ idFor, clear }), [idFor, clear])
}
