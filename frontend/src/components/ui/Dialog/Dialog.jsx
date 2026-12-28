import { useId } from 'react'
import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useModalFocus } from '../../../hooks/useModalFocus.js'
import { IconButton } from '../IconButton'
import styles from './Dialog.module.css'

// A centred modal. footer holds the action buttons. Escape, the close button and a click on the
// backdrop all call onClose. size: small | medium.
/** @param {{ isOpen: boolean, onClose: () => void, title: import('react').ReactNode, description?: import('react').ReactNode, footer?: import('react').ReactNode, size?: string, children?: import('react').ReactNode }} props */
export function Dialog({ isOpen, onClose, title, description = '', footer = null, size = 'small', children }) {
  const titleId = useId()
  const descriptionId = useId()
  const dialogReference = useModalFocus(isOpen, onClose)

  if (!isOpen) {
    return null
  }

  return createPortal(
    // The backdrop is an extra for the mouse. With the keyboard, Escape closes it (useModalFocus).
    // eslint-disable-next-line jsx-a11y/no-static-element-interactions
    <div className={styles.backdrop} onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <div
        ref={dialogReference}
        className={`${styles.dialog} ${styles[size]}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descriptionId : undefined}
        tabIndex={-1}
      >
        <header className={styles.header}>
          <div>
            <h2 id={titleId} className={styles.title}>
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className={styles.description}>
                {description}
              </p>
            )}
          </div>
          <IconButton label={t('Close')} size="small" onClick={onClose}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        </header>
        {children && <div className={styles.body}>{children}</div>}
        {footer && <footer className={styles.footer}>{footer}</footer>}
      </div>
    </div>,
    document.body,
  )
}
