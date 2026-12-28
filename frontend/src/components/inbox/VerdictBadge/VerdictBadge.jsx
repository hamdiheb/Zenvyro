import { AlertTriangle, CheckCircle2, CircleDashed, XCircle } from 'lucide-react'
import styles from './VerdictBadge.module.css'
import { t } from '../../../i18n/staffTexts.js'

// One review verdict (Grammar, Policy, Tone). Always icon + text, never colour alone.
// verdict: passed | failed | needs_improvement | null (the review did not run).
const VERDICT_DISPLAY = {
  passed: { label: t('Passed'), icon: CheckCircle2, tone: 'passed' },
  failed: { label: t('Failed'), icon: XCircle, tone: 'failed' },
  needs_improvement: { label: t('Needs improvement'), icon: AlertTriangle, tone: 'needsImprovement' },
}
const NOT_RUN_DISPLAY = { label: t('Not checked'), icon: CircleDashed, tone: 'notRun' }

export function VerdictBadge({ category, verdict }) {
  const verdictDisplay = VERDICT_DISPLAY[verdict] || NOT_RUN_DISPLAY
  const VerdictIcon = verdictDisplay.icon
  return (
    <span className={`${styles.badge} ${styles[verdictDisplay.tone]}`}>
      <VerdictIcon size={14} aria-hidden="true" />
      <span className={styles.category}>{category}</span>
      <span className={styles.verdict}>{verdictDisplay.label}</span>
    </span>
  )
}
