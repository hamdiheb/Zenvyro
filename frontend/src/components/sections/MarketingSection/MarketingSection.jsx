import { useId } from 'react'
import styles from './MarketingSection.module.css'

// The frame every home page section shares: the anchor id, the 64px / 40px vertical rhythm,
// the content width, and an optional centred header (eyebrow, h2, description).
// tone: plain (app background) | white | tinted (soft primary wash).
export function MarketingSection({ id, eyebrow = '', title = '', description = '', tone = 'plain', className = '', children }) {
  const headingId = useId()
  return (
    <section id={id} className={`${styles.section} ${styles[tone]} ${className}`} aria-labelledby={title ? headingId : undefined}>
      <div className={styles.inner}>
        {title && (
          <header className={styles.header}>
            {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
            <h2 id={headingId} className={styles.title}>
              {title}
            </h2>
            {description && <p className={styles.description}>{description}</p>}
          </header>
        )}
        {children}
      </div>
    </section>
  )
}
