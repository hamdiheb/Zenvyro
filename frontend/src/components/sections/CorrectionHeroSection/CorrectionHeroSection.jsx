import { CorrectionDemo } from '../CorrectionDemo'
import styles from './CorrectionHeroSection.module.css'

// The home page hero: the promise in words, then the correction itself at full width.
// titleLines: each sentence of the headline, on its own line when there is room.
export function CorrectionHeroSection({ id, titleLines, description, actions, note }) {
  return (
    <section id={id} className={styles.hero}>
      <div className={styles.inner}>
        <h1 className={styles.title}>
          {titleLines.map((titleLine, lineIndex) => (
            <span key={titleLine} className={styles.titleLine}>
              {lineIndex > 0 && ' '}
              {titleLine}
            </span>
          ))}
        </h1>
        <div className={styles.introduction}>
          <p className={styles.description}>{description}</p>
          <div>
            <div className={styles.actions}>{actions}</div>
            <p className={styles.note}>{note}</p>
          </div>
        </div>
        <CorrectionDemo />
      </div>
    </section>
  )
}
