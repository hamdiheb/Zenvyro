import { useId } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useModalFocus } from '../../../hooks/useModalFocus.js'
import { IconButton } from '../IconButton'
import styles from './Drawer.module.css'

// A right-side panel for create and edit forms (rules, knowledge articles). The body scrolls,
// the footer with the action buttons stays visible.
export function Drawer({ isOpen, onClose, title, description = '', footer = null, children }) {
  const titleId = useId()
  const drawerReference = useModalFocus(isOpen, onClose)

  if (!isOpen) {
    return null
  }

  return createPortal(
    // The backdrop is an extra for the mouse. With the keyboard, Escape closes it (useModalFocus).
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className={styles.backdrop} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside
        ref={drawerReference}
        className={styles.drawer}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
      >
        <header className={styles.header}>
          <div>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {description && <p className={styles.description}>{description}</p>}
          </div>
          <IconButton label={t('Close')} size="small" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </header>
        <div className={styles.body}>{children}</div>
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </aside>
    </div>,
    document.body,
  )
}
