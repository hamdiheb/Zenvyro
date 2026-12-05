import { Check } from 'lucide-react'
import { ButtonLink } from '../../ui/Button'
import { MarketingSection } from '../MarketingSection'
import styles from './PricingSection.module.css'

// "Free use now": there is no billing in the product, so no prices are shown or invented.
// plan: { name, priceLine, badge, included: [string], ctaLabel, ctaTo, footnote }.
// waitlistPlan is the optional greyed second card; leave it out unless the founders want it.
export function PricingSection({ id, eyebrow, title, description, plan, waitlistPlan = null }) {
  return (
    <MarketingSection id={id} eyebrow={eyebrow} title={title} description={description} tone="tinted">
      <div className={`${styles.cards} ${waitlistPlan ? styles.twoCards : ''}`}>
        <article className={`${styles.card} ${styles.highlighted}`}>
          <span className={styles.badge}>{plan.badge}</span>
          <h3 className={styles.name}>{plan.name}</h3>
          <p className={styles.priceLine}>{plan.priceLine}</p>
          <ul className={styles.included}>
            {plan.included.map((item) => (
              <li key={item} className={styles.includedItem}>
                <Check size={16} aria-hidden="true" className={styles.check} />
                <span>{item}</span>
              </li>
            ))}
          </ul>
          <ButtonLink to={plan.ctaTo} size="large" isFullWidth>
            {plan.ctaLabel}
          </ButtonLink>
          {plan.footnote && <p className={styles.footnote}>{plan.footnote}</p>}
        </article>

        {waitlistPlan && (
          <article className={`${styles.card} ${styles.muted}`}>
            <h3 className={styles.name}>{waitlistPlan.name}</h3>
            <p className={styles.priceLine}>{waitlistPlan.priceLine}</p>
            <ButtonLink href={waitlistPlan.ctaHref} variant="secondary" size="large" isFullWidth>
              {waitlistPlan.ctaLabel}
            </ButtonLink>
          </article>
        )}
      </div>
    </MarketingSection>
  )
}
