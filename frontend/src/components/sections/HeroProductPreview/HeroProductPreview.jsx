import { PenLine, ShieldCheck } from 'lucide-react'
import {
  EXAMPLE_VERDICTS,
  RISKY_AGENT_DRAFT,
  SAMPLE_CUSTOMER_MESSAGE_RECORD,
} from '../../../home/ruleEnforcementExample.js'
import { Avatar } from '../../ui/Avatar'
import { ModeBadge } from '../../ui/ModeBadge'
import { StatusPill } from '../../ui/StatusPill'
import { MessageBubble } from '../../inbox/MessageBubble'
import { VerdictBadge } from '../../inbox/VerdictBadge'
import styles from './HeroProductPreview.module.css'

// The hero's product preview: an inbox thread with a customer message, the agent's risky draft and
// the review opening with its three verdicts. Built from the real inbox components with static data,
// so it stays in sync with the product. Decorative: the same story is told in text on the page.
export function HeroProductPreview() {
  return (
    <figure className={styles.preview} aria-label="Preview of the Zenvyro inbox reviewing an agent's draft">
      <div className={styles.threadHeader} aria-hidden="true">
        <Avatar name="Customer" size="medium" />
        <span className={styles.customerName}>Customer</span>
        <StatusPill status="open" />
        <ModeBadge mode="human" />
      </div>
      <div className={styles.thread}>
        <MessageBubble message={SAMPLE_CUSTOMER_MESSAGE_RECORD} customerName="Customer" />
        <div className={styles.draft}>
          <p className={styles.draftLabel}>
            <PenLine size={12} aria-hidden="true" />
            Agent draft, not sent
          </p>
          <p className={styles.draftText}>{RISKY_AGENT_DRAFT}</p>
        </div>
      </div>
      <div className={styles.reviewPanel}>
        <p className={styles.reviewTitle}>
          <ShieldCheck size={16} aria-hidden="true" />
          Zenvyro review
        </p>
        <div className={styles.verdicts}>
          <VerdictBadge category="Grammar" verdict={EXAMPLE_VERDICTS.grammar} />
          <VerdictBadge category="Business policy" verdict={EXAMPLE_VERDICTS.policy} />
          <VerdictBadge category="Brand tone" verdict={EXAMPLE_VERDICTS.tone} />
        </div>
      </div>
    </figure>
  )
}
