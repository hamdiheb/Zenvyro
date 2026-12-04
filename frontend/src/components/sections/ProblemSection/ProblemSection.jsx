import { MarketingSection } from '../MarketingSection'
import styles from './ProblemSection.module.css'

// "The problem": short cards of icon + title + one sentence. problems: [{ title, description, icon }].
export function ProblemSection({ id, eyebrow, title, description, problems }) {
  return (
    <MarketingSection id={id} eyebrow={eyebrow} title={title} description={description} tone="white">
      <ul className={styles.grid}>
        {problems.map((problem) => {
          const ProblemIcon = problem.icon
          return (
            <li key={problem.title} className={styles.card}>
              <span className={styles.icon}>
                <ProblemIcon size={24} aria-hidden="true" />
              </span>
              <h3 className={styles.title}>{problem.title}</h3>
              <p className={styles.description}>{problem.description}</p>
            </li>
          )
        })}
      </ul>
    </MarketingSection>
  )
}
