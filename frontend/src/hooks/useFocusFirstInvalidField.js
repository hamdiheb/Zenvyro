import { useEffect } from 'react'

// After a failed submit, moves focus to the first field the form marks invalid (aria-invalid="true"),
// so keyboard and screen reader users land on the problem (DESIGN_GUIDELINES.md §5.4).
// submitAttempt is a number the form increments on every failed submit, so the same error twice still refocuses.
export function useFocusFirstInvalidField(formReference, submitAttempt) {
  useEffect(() => {
    if (submitAttempt === 0) {
      return
    }
    formReference.current?.querySelector('[aria-invalid="true"]')?.focus()
  }, [formReference, submitAttempt])
}
