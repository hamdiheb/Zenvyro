import { createPortal } from 'react-dom'
import { t } from '../../../i18n/staffTexts.js'
import { useModalFocus } from '../../../hooks/useModalFocus.js'
import styles from './NavigationDrawer.module.css'

// The staff menu below 1024px: the sidebar slides in over the page. It closes on Escape, on a tap outside,
// and when a link is followed (also one to the page already open, such as Inbox to Assigned to me).
export function NavigationDrawer({ isOpen, onClose, children }) {
  const drawerReference = useModalFocus(isOpen, onClose)

  if (!isOpen) {
    return null
  }

  return createPortal(
    // The backdrop is an extra for the mouse. With the keyboard, Escape closes it (useModalFocus).
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions, jsx-a11y/click-events-have-key-events
    <div className={styles.backdrop} onClick={(event) => (event.target === event.currentTarget || /** @type {Element} */ (event.target).closest('a')) && onClose()}>
      <div
        ref={drawerReference}
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-label={t('Menu')}
        tabIndex={-1}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}
