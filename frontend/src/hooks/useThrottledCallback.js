import { useCallback, useEffect, useRef } from 'react'

// Runs the callback at once, then at most once per interval while calls keep coming. The last call always runs.
export function useThrottledCallback(callback, intervalMilliseconds) {
  const timeoutReference = useRef(null)
  const isWaitingReference = useRef(false)
  const callbackReference = useRef(callback)

  useEffect(() => {
    callbackReference.current = callback
  })
  useEffect(() => () => {
    clearTimeout(timeoutReference.current)
    timeoutReference.current = null
  }, [])

  return useCallback(() => {
    if (timeoutReference.current) {
      isWaitingReference.current = true
      return
    }
    const runAndWait = () => {
      isWaitingReference.current = false
      callbackReference.current()
      timeoutReference.current = setTimeout(() => {
        timeoutReference.current = null
        if (isWaitingReference.current) {
          runAndWait()
        }
      }, intervalMilliseconds)
    }
    runAndWait()
  }, [intervalMilliseconds])
}
