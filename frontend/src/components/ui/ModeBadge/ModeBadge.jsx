import { Sparkles, User } from 'lucide-react'
import styles from './ModeBadge.module.css'
import { t } from '../../../i18n/staffTexts.js'

// AI mode uses the AI gradient so it never looks like a human badge.
export function ModeBadge({ mode }) {
  const isAiMode = mode === 'ai'
  return (
    <span className={`${styles.badge} ${isAiMode ? styles.ai : styles.human}`}>
      {isAiMode ? <Sparkles size={12} aria-hidden="true" /> : <User size={12} aria-hidden="true" />}
      {isAiMode ? t('AI') : t('Human')}
    </span>
  )
}
