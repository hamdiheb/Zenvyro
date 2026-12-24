import { DRAFT_PIECES } from '../../../home/ruleEnforcementExample.js'
import styles from './StruckDraft.module.css'

const STRUCK_PIECES = DRAFT_PIECES.filter((piece) => piece.brokenRule)

// The agent's draft with an edit mark drawn through each phrase that breaks a rule. The small number matches the
// numbered list of broken rules beside it. tone: light (on white) | dark (on ink).
export function StruckDraft({ tone = 'light', hasRuleNumbers = true, className = '' }) {
  return (
    <p className={`${styles.draft} ${styles[tone]} ${className}`}>
      {DRAFT_PIECES.map((piece) => {
        if (!piece.brokenRule) {
          return <span key={piece.text}>{piece.text}</span>
        }
        const struckIndex = STRUCK_PIECES.indexOf(piece)
        return (
          <span key={piece.text} style={{ '--step': struckIndex }}>
            <del className={styles.struck}>{piece.text}</del>
            {hasRuleNumbers && (
              <sup className={styles.mark} aria-hidden="true">
                {struckIndex + 1}
              </sup>
            )}
          </span>
        )
      })}
    </p>
  )
}
