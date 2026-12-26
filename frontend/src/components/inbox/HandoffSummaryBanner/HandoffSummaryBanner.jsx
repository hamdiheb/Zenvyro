import { Sparkles } from 'lucide-react'
import { formatEuropeanDateTime } from '../../../utils/dateFormatting.js'
import styles from './HandoffSummaryBanner.module.css'

// The AI's note for the person who takes over (#213). It arrives some seconds after the hand-over.
export function HandoffSummaryBanner({ summary, writtenAt }) {
  return (
    <div className={styles.banner} role="status">
      <Sparkles size={18} aria-hidden="true" className={styles.icon} />
      <p className={styles.text}>
        <strong>AI summary {formatEuropeanDateTime(writtenAt)}:</strong> {summary}
      </p>
    </div>
  )
}
