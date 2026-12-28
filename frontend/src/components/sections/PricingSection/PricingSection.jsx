import { Check } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { ButtonLink } from '../../ui/Button'
import { MarketingSection } from '../MarketingSection'
import styles from './PricingSection.module.css'

// "Free use now": there is no billing in the product, so no prices are shown or invented.
// plan: { priceLine, included: [string], ctaLabel, ctaTo, footnote }.
export function PricingSection({ id, title, description, plan }) {
  return (
    <MarketingSection id={id} title={title} description={description} tone="white" layout="split">
      <p className={styles.priceLine}>{plan.priceLine}</p>
      <ul className={styles.included} aria-label={t('Included')}>
        {plan.included.map((item) => (
          <li key={item} className={styles.includedItem}>
            <Check size={16} aria-hidden="true" className={styles.check} />
            <span>{item}</span>
          </li>
        ))}
      </ul>
      <div className={styles.action}>
        <ButtonLink to={plan.ctaTo} size="large">
          {plan.ctaLabel}
        </ButtonLink>
        <p className={styles.footnote}>{plan.footnote}</p>
      </div>
    </MarketingSection>
  )
}
