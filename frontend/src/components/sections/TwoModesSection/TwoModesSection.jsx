import { ModeBadge } from '../../ui/ModeBadge'
import { MarketingSection } from '../MarketingSection'
import styles from './TwoModesSection.module.css'

// "How it works": AI Autopilot and Human Copilot side by side, each as the steps a message goes through.
// modes: [{ value: 'ai' | 'human', name, summary, steps: [string], finalStep }].
export function TwoModesSection({ id, title, description, modes, footnote }) {
  return (
    <MarketingSection id={id} title={title} description={description} tone="white">
      <div className={styles.modes}>
        {modes.map((mode) => (
          <article key={mode.value}>
            <h3 className={styles.modeName}>
              {mode.name}
              <ModeBadge mode={mode.value} />
            </h3>
            <p className={styles.modeSummary}>{mode.summary}</p>
            <ol className={styles.timeline}>
              {mode.steps.map((step) => (
                <li key={step} className={styles.step}>
                  {step}
                </li>
              ))}
              <li className={`${styles.step} ${styles.finalStep}`}>{mode.finalStep}</li>
            </ol>
          </article>
        ))}
      </div>
      <p className={styles.footnote}>{footnote}</p>
    </MarketingSection>
  )
}
