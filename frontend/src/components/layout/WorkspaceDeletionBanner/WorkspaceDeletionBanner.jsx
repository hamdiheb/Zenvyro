import { Link } from 'react-router-dom'
import { AlertTriangle } from 'lucide-react'
import { formatEuropeanDate } from '../../../utils/dateFormatting.js'
import styles from './WorkspaceDeletionBanner.module.css'

// Shown on every staff page while the workspace waits to be deleted (#203). The owner can cancel from the
// Data and privacy page; everyone else is told to ask the owner.
export function WorkspaceDeletionBanner({ deletionDueAt, isOwner }) {
  return (
    <div className={styles.banner} role="status">
      <AlertTriangle size={16} className={styles.icon} aria-hidden="true" />
      <p className={styles.text}>
        This workspace and all its data will be permanently deleted on {formatEuropeanDate(deletionDueAt)}. The chat
        widget is off until then.{' '}
        {isOwner ? (
          <Link to="/dashboard/data-privacy" className={styles.link}>
            Review or cancel
          </Link>
        ) : (
          'If this is a mistake, ask the owner to cancel it.'
        )}
      </p>
    </div>
  )
}
