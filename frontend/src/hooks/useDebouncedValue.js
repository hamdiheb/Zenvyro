import { useEffect, useState } from 'react'

// The value once it has not changed for delayMilliseconds, so typing sends one request, not one per key.
export function useDebouncedValue(value, delayMilliseconds) {
  const [debouncedValue, setDebouncedValue] = useState(value)
  useEffect(() => {
    const timeoutId = setTimeout(() => setDebouncedValue(value), delayMilliseconds)
    return () => clearTimeout(timeoutId)
  }, [value, delayMilliseconds])
  return debouncedValue
}
