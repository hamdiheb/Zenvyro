import styles from './TypingIndicator.module.css'

// Three pulsing dots in the AI colours, with a label for screen readers (and on screen when showLabel is set).
// Used while the AI writes a reply: in the widget for the visitor, and in the inbox thread for staff.
export function TypingIndicator({ label, showLabel = false }) {
  return (
    <span className={styles.typingIndicator} role="status">
      <span className={styles.dots} aria-hidden="true">
        <span className={styles.dot} />
        <span className={styles.dot} />
        <span className={styles.dot} />
      </span>
      <span className={showLabel ? styles.label : 'visuallyHidden'}>{label}</span>
    </span>
  )
}
