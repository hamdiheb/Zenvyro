import { AlertTriangle } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { formatEuropeanDateTime } from '../../../utils/dateFormatting.js'
import styles from './EscalatedBanner.module.css'

// Shown above the thread while the status is escalated: "Escalated 15/03/2027 14:05: Asked for a refund".
export function EscalatedBanner({ escalatedAt, escalationReason }) {
  return (
    <div className={styles.banner} role="status">
      <AlertTriangle size={18} aria-hidden="true" className={styles.icon} />
      <p className={styles.text}>
        <strong>{t('Escalated', { context: 'one' })}{escalatedAt ? ` ${formatEuropeanDateTime(escalatedAt)}` : ''}</strong>
        {escalationReason ? `: ${escalationReason}` : t('. No reason was given.')}
      </p>
    </div>
  )
}
