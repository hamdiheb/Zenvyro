import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { APPROVED_REPLY, DRAFT_PIECES, SAMPLE_CUSTOMER_MESSAGE } from '../../../home/ruleEnforcementExample.js'
import { StruckDraft } from './StruckDraft.jsx'
import styles from './CorrectionDemo.module.css'

// The product in one picture: the agent's draft, with the phrases that break a rule struck out, beside the reply the
// customer receives. It plays once on load with CSS only, so every word is in the page from the start for screen
// readers, and with reduced motion the finished state shows at once.
export function CorrectionDemo() {
  const [playCount, setPlayCount] = useState(0)
  const brokenRules = DRAFT_PIECES.filter((piece) => piece.brokenRule).map((piece) => piece.brokenRule)

  return (
    <figure className={styles.demo} aria-label={t('Example of a reply corrected by Zenvyro')}>
      <p className={styles.customerMessage}>
        <span className={styles.label}>{t('The customer writes')}</span>
        {SAMPLE_CUSTOMER_MESSAGE}
      </p>
      <div key={playCount} className={styles.sheets}>
        <div className={styles.draftSheet}>
          <p className={styles.label}>{t("Your agent's draft")}</p>
          <StruckDraft className={styles.reply} />
          <ol className={styles.brokenRules} aria-label={t('Rules this draft breaks')}>
            {brokenRules.map((rule, ruleIndex) => (
              <li key={rule} className={styles.brokenRule} style={{ '--step': ruleIndex }}>
                <span className={styles.ruleNumber} aria-hidden="true">
                  {ruleIndex + 1}
                </span>
                {rule}
              </li>
            ))}
          </ol>
        </div>
        <div className={styles.approvedSheet}>
          <p className={styles.label}>{t('What the customer receives')}</p>
          <p className={`${styles.reply} ${styles.approvedReply}`}>{APPROVED_REPLY}</p>
        </div>
      </div>
      <figcaption className={styles.caption}>
        <span>{t('Zenvyro suggests the new wording. Your agent approves it before it is sent.')}</span>
        <button type="button" className={styles.replayButton} onClick={() => setPlayCount((count) => count + 1)}>
          <RotateCcw size={14} aria-hidden="true" />
          {t('Play again')}
        </button>
      </figcaption>
    </figure>
  )
}
