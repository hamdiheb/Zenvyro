import { useCallback, useEffect, useRef, useState } from 'react'

const MOVES = {
  ArrowDown: (index, count) => (index + 1) % count,
  ArrowUp: (index, count) => (index - 1 + count) % count,
  Home: () => 0,
  End: (_index, count) => count - 1,
}

// A small menu that opens from a button (#197), with the keys screen reader users expect of role="menu": the first item
// has the focus when it opens, arrows, Home and End move, Escape and Tab close it. Escape gives the focus back to the button.
// Put containerReference around both, buttonProps on the button and menuProps on the menu. The items are role="menuitem".
export function useMenu() {
  const [isOpen, setIsOpen] = useState(false)
  const containerReference = useRef(null)
  const buttonReference = useRef(null)
  const menuReference = useRef(null)
  const close = useCallback(() => setIsOpen(false), [])

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }
    menuReference.current?.querySelector('[role="menuitem"]')?.focus()
    const closeOnOutsideClick = (event) => {
      if (!containerReference.current?.contains(event.target)) {
        setIsOpen(false)
      }
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeOnOutsideClick)
  }, [isOpen])

  const handleMenuKeyDown = (event) => {
    if (event.key === 'Escape') {
      event.stopPropagation()
      close()
      buttonReference.current?.focus()
      return
    }
    if (event.key === 'Tab') {
      close()
      return
    }
    const move = MOVES[event.key]
    if (move) {
      event.preventDefault()
      const items = [...menuReference.current.querySelectorAll('[role="menuitem"]')]
      items[move(items.indexOf(document.activeElement), items.length)]?.focus()
    }
  }

  return {
    isOpen,
    close,
    containerReference,
    buttonProps: {
      ref: buttonReference,
      'aria-haspopup': /** @type {'menu'} */ ('menu'),
      'aria-expanded': isOpen,
      onClick: () => setIsOpen((wasOpen) => !wasOpen),
    },
    menuProps: { ref: menuReference, role: 'menu', tabIndex: -1, onKeyDown: handleMenuKeyDown },
  }
}
