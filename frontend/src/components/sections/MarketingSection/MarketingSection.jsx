import { useId } from 'react'
import styles from './MarketingSection.module.css'

// The frame every home page section shares: the anchor id, the vertical rhythm, the content width and a
// left-aligned header (h2 and an optional line).
// tone: plain (app background) | white. layout: stacked (header above) | split (header in a left column from 1024px).
export function MarketingSection({ id, title, description = '', tone = 'plain', layout = 'stacked', children }) {
  const headingId = useId()
  return (
    <section id={id} className={`${styles.section} ${styles[tone]}`} aria-labelledby={headingId}>
      <div className={`${styles.inner} ${styles[layout]}`}>
        <header className={styles.header}>
          <h2 id={headingId} className={styles.title}>
            {title}
          </h2>
          {description && <p className={styles.description}>{description}</p>}
        </header>
        <div className={styles.content}>{children}</div>
      </div>
    </section>
  )
}
