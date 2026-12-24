import { MarketingSection } from '../MarketingSection'
import styles from './SecuritySection.module.css'

// A short, factual list. Only state what is true in the code: no certifications (GDPR, SOC 2, ISO)
// until they are legally confirmed ([TO CONFIRM], DESIGN_GUIDELINES.md §4.5).
// facts: [{ title, description }].
export function SecuritySection({ id, title, facts }) {
  return (
    <MarketingSection id={id} title={title} tone="plain" layout="split">
      <ul className={styles.list}>
        {facts.map((fact) => (
          <li key={fact.title}>
            <h3 className={styles.title}>{fact.title}</h3>
            <p className={styles.description}>{fact.description}</p>
          </li>
        ))}
      </ul>
    </MarketingSection>
  )
}
