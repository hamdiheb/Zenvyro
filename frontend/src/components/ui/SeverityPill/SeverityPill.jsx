import styles from './SeverityPill.module.css'

const SEVERITY_LABELS = { low: 'Low', medium: 'Medium', high: 'High', critical: 'Critical' }

// A business rule or review issue severity. High and critical use red tones; the text label always shows.
export function SeverityPill({ severity }) {
  return <span className={`${styles.pill} ${styles[severity] || ''}`}>{SEVERITY_LABELS[severity] || severity}</span>
}
