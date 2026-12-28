import styles from './SeverityPill.module.css'
import { t } from '../../../i18n/staffTexts.js'

const SEVERITY_LABELS = { low: t('Low'), medium: t('Medium'), high: t('High'), critical: t('Critical') }

// A business rule or review issue severity. High and critical use red tones; the text label always shows.
export function SeverityPill({ severity }) {
  return <span className={`${styles.pill} ${styles[severity] || ''}`}>{SEVERITY_LABELS[severity] || severity}</span>
}
