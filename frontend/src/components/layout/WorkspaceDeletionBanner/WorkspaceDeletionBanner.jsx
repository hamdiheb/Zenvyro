import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { formatEuropeanDate } from '../../../utils/dateFormatting.js'
import styles from './WorkspaceDeletionBanner.module.css'

// Shown on every staff page while the workspace waits to be deleted (#203). The owner can cancel from the
// Data and privacy page; everyone else is told to ask the owner.
export function WorkspaceDeletionBanner({ deletionDueAt, isOwner }) {
  return (
    <div className={styles.banner} role="status">
      <AlertTriangle size={16} className={styles.icon} aria-hidden="true" />
      <p className={styles.text}>
        {t('This workspace and all its data will be permanently deleted on {{deletionDueAt}}. The chat widget is off until then.', { deletionDueAt: formatEuropeanDate(deletionDueAt) })}{' '}
        {isOwner ? (
          <Link to="/dashboard/data-privacy" className={styles.link}>
            {t('Review or cancel')}
          </Link>
        ) : (
          t('If this is a mistake, ask the owner to cancel it.')
        )}
      </p>
    </div>
  )
}
