import { MarketingSection } from '../MarketingSection'
import styles from './FeatureGridSection.module.css'

// features: [{ title, description, icon, tag? }]. 3 columns on desktop, 2 on tablet, 1 on mobile.
// tag marks a feature that is not live yet (for example "Coming soon").
export function FeatureGridSection({ id, eyebrow, title, description, features }) {
  return (
    <MarketingSection id={id} eyebrow={eyebrow} title={title} description={description} tone="white">
      <ul className={styles.grid}>
        {features.map((feature) => {
          const FeatureIcon = feature.icon
          return (
            <li key={feature.title} className={styles.card}>
              <span className={styles.icon}>
                <FeatureIcon size={24} aria-hidden="true" />
              </span>
              <h3 className={styles.title}>
                {feature.title}
                {feature.tag && <span className={styles.tag}>{feature.tag}</span>}
              </h3>
              <p className={styles.description}>{feature.description}</p>
            </li>
          )
        })}
      </ul>
    </MarketingSection>
  )
}
