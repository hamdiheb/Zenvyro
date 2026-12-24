import { createPortal } from 'react-dom'
import { useModalFocus } from '../../../hooks/useModalFocus.js'
import styles from './NavigationDrawer.module.css'

// The staff menu below 1024px: the sidebar slides in over the page. It closes on Escape, on a tap outside,
// and when a link is followed (also one to the page already open, such as Inbox to Assigned to me).
export function NavigationDrawer({ isOpen, onClose, children }) {
  const drawerReference = useModalFocus(isOpen, onClose)

  if (!isOpen) {
    return null
  }

  const closeAfterNavigation = (event) => {
    if (event.target.closest('a')) {
      onClose()
    }
  }

  return createPortal(
    <div className={styles.backdrop} onClick={onClose}>
      <div
        ref={drawerReference}
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-label="Menu"
        tabIndex={-1}
        onClick={(event) => {
          event.stopPropagation()
          closeAfterNavigation(event)
        }}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
