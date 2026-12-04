import { MarketingSection } from '../MarketingSection'
import styles from './SecuritySection.module.css'

// A short, factual list. Only state what is true in the code: no certifications (GDPR, SOC 2, ISO)
// until they are legally confirmed ([TO CONFIRM], DESIGN_GUIDELINES.md §4.9).
// facts: [{ title, description, icon }].
export function SecuritySection({ id, eyebrow, title, description, facts }) {
  return (
    <MarketingSection id={id} eyebrow={eyebrow} title={title} description={description} tone="white">
      <ul className={styles.list}>
        {facts.map((fact) => {
          const FactIcon = fact.icon
          return (
            <li key={fact.title} className={styles.item}>
              <span className={styles.icon}>
                <FactIcon size={20} aria-hidden="true" />
              </span>
              <div>
                <h3 className={styles.title}>{fact.title}</h3>
                <p className={styles.description}>{fact.description}</p>
              </div>
            </li>
          )
        })}
      </ul>
    </MarketingSection>
  )
}
