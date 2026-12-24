import { ButtonLink } from '../../ui/Button'
import styles from './CallToActionBand.module.css'

// The closing call to action, on the same dark ink as the footer below it.
export function CallToActionBand({ title, primaryLabel, primaryTo, secondaryLabel, secondaryTo }) {
  return (
    <section className={styles.band} aria-labelledby="final-call-to-action-title">
      <div className={styles.inner}>
        <h2 id="final-call-to-action-title" className={styles.title}>
          {title}
        </h2>
        <div className={styles.actions}>
          <ButtonLink to={primaryTo} size="large" className={styles.primaryButton}>
            {primaryLabel}
          </ButtonLink>
          <ButtonLink to={secondaryTo} variant="ghost" size="large" className={styles.secondaryLink}>
            {secondaryLabel}
          </ButtonLink>
        </div>
      </div>
    </section>
  )
}
