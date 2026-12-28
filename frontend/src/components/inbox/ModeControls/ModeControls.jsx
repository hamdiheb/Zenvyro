import { Sparkles, UserRound } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { Button } from '../../ui/Button'
import styles from './ModeControls.module.css'

// The mode switch in the thread header. In AI Autopilot the agent can take over; in Human Copilot
// they can hand the conversation back to the AI, unless the business keeps that to managers.
// A resolved conversation shows neither: it has to be reopened first.
export function ModeControls({ mode, status, canHandBack, onTakeOver, onHandToAi, isChangingMode }) {
  if (status === 'resolved') {
    return null
  }
  if (mode === 'ai') {
    return (
      <Button
        size="small"
        leadingIcon={<UserRound size={16} aria-hidden="true" />}
        onClick={onTakeOver}
        isLoading={isChangingMode}
      >
        {t('Take over')}
      </Button>
    )
  }
  if (!canHandBack) {
    return null
  }
  return (
    <button type="button" className={styles.handBackButton} onClick={onHandToAi} disabled={isChangingMode}>
      <span className={styles.handBackInner}>
        <Sparkles size={16} aria-hidden="true" className={styles.sparkle} />
        {t('Hand back to AI')}
      </span>
    </button>
  )
}
