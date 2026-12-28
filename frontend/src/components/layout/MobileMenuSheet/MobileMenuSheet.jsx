import { createPortal } from 'react-dom'
import { X } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useModalFocus } from '../../../hooks/useModalFocus.js'
import { BrandLogo } from '../../ui/BrandLogo'
import { IconButton } from '../../ui/IconButton'
import styles from './MobileMenuSheet.module.css'

// The full-height menu the public navbar opens below 768px. links: [{ label, href }].
// footer holds the account actions (Sign in, Start free or Open dashboard).
export function MobileMenuSheet({ isOpen, onClose, links, footer = null }) {
  const sheetReference = useModalFocus(isOpen, onClose)

  if (!isOpen) {
    return null
  }

  return createPortal(
    <div
      ref={sheetReference}
      className={styles.sheet}
      role="dialog"
      aria-modal="true"
      aria-label={t('Menu')}
      tabIndex={-1}
    >
      <div className={styles.header}>
        <BrandLogo />
        <IconButton label={t('Close menu')} onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </IconButton>
      </div>
      <nav aria-label={t('Website sections')}>
        <ul className={styles.links}>
          {links.map((link) => (
            <li key={link.href}>
              <a href={link.href} className={styles.link} onClick={onClose}>
                {link.label}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      {footer && <div className={styles.footer}>{footer}</div>}
    </div>,
    document.body,
  )
}
