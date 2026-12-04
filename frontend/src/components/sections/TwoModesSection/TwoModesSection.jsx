import { useState } from 'react'
import { Sparkles, UserRound } from 'lucide-react'
import { MarketingSection } from '../MarketingSection'
import styles from './TwoModesSection.module.css'

// "How it works": AI Autopilot and Human Copilot side by side, with a toggle above them.
// On desktop both panels show and the toggle highlights one; on mobile only the chosen one shows.
// modes: [{ value: 'ai' | 'human', name, summary, steps: [string], finalStep, tag? }].
export function TwoModesSection({ id, eyebrow, title, description, modes, footnote }) {
  const [selectedMode, setSelectedMode] = useState(modes[0].value)

  return (
    <MarketingSection id={id} eyebrow={eyebrow} title={title} description={description} tone="plain">
      <div className={styles.toggle} role="group" aria-label="Choose a mode">
        {modes.map((mode) => (
          <button
            key={mode.value}
            type="button"
            className={`${styles.toggleButton} ${selectedMode === mode.value ? styles.toggleActive : ''}`}
            aria-pressed={selectedMode === mode.value}
            onClick={() => setSelectedMode(mode.value)}
          >
            {mode.name}
          </button>
        ))}
      </div>

      <div className={styles.panels}>
        {modes.map((mode) => {
          const isAiMode = mode.value === 'ai'
          const ModeIcon = isAiMode ? Sparkles : UserRound
          const isSelected = selectedMode === mode.value
          return (
            <article
              key={mode.value}
              className={`${styles.panel} ${isAiMode ? styles.aiPanel : styles.humanPanel} ${isSelected ? styles.selected : styles.unselected}`}
            >
              <div className={styles.panelInner}>
                <header className={styles.panelHeader}>
                  <span className={`${styles.modeIcon} ${isAiMode ? styles.aiIcon : styles.humanIcon}`}>
                    <ModeIcon size={20} aria-hidden="true" />
                  </span>
                  <div>
                    <h3 className={styles.modeName}>
                      {mode.name}
                      {mode.tag && <span className={styles.tag}>{mode.tag}</span>}
                    </h3>
                    <p className={styles.modeSummary}>{mode.summary}</p>
                  </div>
                </header>
                <ol className={styles.timeline}>
                  {mode.steps.map((step) => (
                    <li key={step} className={styles.step}>
                      {step}
                    </li>
                  ))}
                  <li className={`${styles.step} ${styles.finalStep}`}>{mode.finalStep}</li>
                </ol>
              </div>
            </article>
          )
        })}
      </div>

      <p className={styles.footnote}>{footnote}</p>
    </MarketingSection>
  )
}
