import { Link } from 'react-router-dom'
import { ShieldCheck } from 'lucide-react'
import { EXAMPLE_VERDICTS } from '../../../home/ruleEnforcementExample.js'
import { BrandLogo } from '../../ui/BrandLogo'
import { VerdictBadge } from '../../inbox/VerdictBadge'
import styles from './AuthCardSection.module.css'

// The sign-in, sign-up and invitation frame. Desktop: the form card on the left and a calm brand panel on
// the right (AI gradient, one line, a small preview of the verdict badges). Mobile shows only the form card.
export function AuthCardSection({ title, description, footer = null, children }) {
  return (
    <div className={styles.page}>
      <section className={styles.formSide}>
        <div className={styles.card}>
          <Link to="/" className={styles.logoRow} aria-label="Zenvyro home">
            <BrandLogo size="large" />
          </Link>
          <h1 className={styles.title}>{title}</h1>
          {description && <p className={styles.description}>{description}</p>}
          <div className={styles.body}>{children}</div>
          {footer && <div className={styles.footer}>{footer}</div>}
        </div>
      </section>

      <aside className={styles.brandPanel} aria-hidden="true">
        <div className={styles.brandContent}>
          <ShieldCheck size={32} className={styles.brandIcon} />
          <p className={styles.quote}>Every reply checked before it is sent.</p>
          <div className={styles.verdicts}>
            <VerdictBadge category="Grammar" verdict={EXAMPLE_VERDICTS.grammar} />
            <VerdictBadge category="Business policy" verdict={EXAMPLE_VERDICTS.policy} />
            <VerdictBadge category="Brand tone" verdict={EXAMPLE_VERDICTS.tone} />
          </div>
        </div>
      </aside>
    </div>
  )
}
