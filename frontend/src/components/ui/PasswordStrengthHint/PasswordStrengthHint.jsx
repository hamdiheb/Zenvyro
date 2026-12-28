import styles from './PasswordStrengthHint.module.css'
import { t } from '../../../i18n/staffTexts.js'

const MINIMUM_LENGTH = 8
const STRONG_LENGTH = 12

// A length-only hint under the password field. The backend also refuses common passwords (#162) and
// says so on submit; the hint only judges the length.
function readStrength(length) {
  if (length >= STRONG_LENGTH) {
    return { level: 'strong', label: t('Strong: long passwords are hard to guess.') }
  }
  if (length >= MINIMUM_LENGTH) {
    return { level: 'good', label: t('Good. A few more characters make it stronger.') }
  }
  return { level: 'short', label: t('Use at least {{limit}} characters.', { limit: MINIMUM_LENGTH }) }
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
