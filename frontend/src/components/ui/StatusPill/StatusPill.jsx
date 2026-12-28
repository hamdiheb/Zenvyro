import styles from './StatusPill.module.css'
import { t } from '../../../i18n/staffTexts.js'

const STATUS_LABELS = {
  open: t('Open', { context: 'one' }),
  pending: t('Pending', { context: 'one' }),
  resolved: t('Resolved', { context: 'one' }),
  escalated: t('Escalated', { context: 'one' }),
}

export function StatusPill({ status }) {
  return <span className={`${styles.pill} ${styles[status] || ''}`}>{STATUS_LABELS[status] || status}</span>
}
