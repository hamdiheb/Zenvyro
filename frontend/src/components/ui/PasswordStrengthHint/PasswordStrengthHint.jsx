import styles from './PasswordStrengthHint.module.css'

const MINIMUM_LENGTH = 8
const STRONG_LENGTH = 12

// A length-only hint under the password field. The backend enforces 8 to 72 characters and nothing
// else, so the hint never pretends to judge anything more.
function readStrength(length) {
  if (length >= STRONG_LENGTH) {
    return { level: 'strong', label: 'Strong: long passwords are hard to guess.' }
  }
  if (length >= MINIMUM_LENGTH) {
    return { level: 'good', label: 'Good. A few more characters make it stronger.' }
  }
  return { level: 'short', label: `Use at least ${MINIMUM_LENGTH} characters.` }
}

export function PasswordStrengthHint({ password }) {
  const { level, label } = readStrength(password.length)
  const filledSegments = level === 'strong' ? 3 : level === 'good' ? 2 : password.length > 0 ? 1 : 0
  return (
    <div className={styles.hint}>
      <div className={styles.bar} aria-hidden="true">
        {[1, 2, 3].map((segment) => (
          <span key={segment} className={`${styles.segment} ${segment <= filledSegments ? styles[level] : ''}`} />
        ))}
      </div>
      <p className={styles.label} aria-live="polite">
        {label}
      </p>
    </div>
  )
}
