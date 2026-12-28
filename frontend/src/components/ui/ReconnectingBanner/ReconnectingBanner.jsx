import { WifiOff } from 'lucide-react'
import styles from './ReconnectingBanner.module.css'
import { useTranslation } from 'react-i18next'

// Shown while the live connection is away (#193), in the inbox and in the widget. The status element is always in
// the page, so screen readers announce the text when it appears.
export function ReconnectingBanner({ isReconnecting }) {
  const { t } = useTranslation()
  return (
    <div role="status">
      {isReconnecting && (
        <p className={styles.banner}>
          <WifiOff size={14} aria-hidden="true" className={styles.icon} />
          {t('ui.reconnecting')}
        </p>
      )}
    </div>
  )
}
