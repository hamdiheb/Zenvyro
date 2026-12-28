import styles from './Spinner.module.css'
import { t } from '../../../i18n/staffTexts.js'

export function Spinner({ size = 20, label = t('Loading') }) {
  return (
    <span className={styles.spinner} style={{ width: size, height: size }} role="status">
      <span className="visuallyHidden">{label}</span>
    </span>
  )
}
