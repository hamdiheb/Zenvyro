import { useEffect, useRef } from 'react'

const FOCUSABLE_SELECTOR =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'

// Shared by Dialog and Drawer while they are open: moves focus inside, keeps Tab inside,
// closes on Escape, locks page scroll, and gives focus back to the opener on close.
export function useModalFocus(isOpen, onClose) {
  const containerReference = useRef(null)
  const onCloseReference = useRef(onClose)

  useEffect(() => {
    onCloseReference.current = onClose
  })

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }
    const previouslyFocusedElement = /** @type {HTMLElement | null} */ (document.activeElement)
    const container = containerReference.current
    const firstFocusable = container?.querySelector('[data-autofocus]') || container?.querySelector(FOCUSABLE_SELECTOR)
    ;(firstFocusable || container)?.focus()

    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        onCloseReference.current?.()
        return
      }
      if (event.key !== 'Tab' || !container) {
        return
      }
      const focusableElements = [...container.querySelectorAll(FOCUSABLE_SELECTOR)]
      if (focusableElements.length === 0) {
        event.preventDefault()
        return
      }
      const firstElement = focusableElements[0]
      const lastElement = focusableElements[focusableElements.length - 1]
      if (event.shiftKey && document.activeElement === firstElement) {
        event.preventDefault()
        lastElement.focus()
      } else if (!event.shiftKey && document.activeElement === lastElement) {
        event.preventDefault()
        firstElement.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('keydown', handleKeyDown)
      document.body.style.overflow = previousOverflow
      previouslyFocusedElement?.focus?.()
    }
  }, [isOpen])

  return containerReference
}
