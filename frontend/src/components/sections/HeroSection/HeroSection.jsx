import styles from './HeroSection.module.css'

// A full-width hero: copy on the left, an illustration or product preview on the right (stacked on mobile).
// variant: storefront (the Acme Shoes demo) | product (the Zenvyro home page, with a pill eyebrow,
// a 56px headline, a secondary call to action and a small note under the buttons).
export function HeroSection({
  id,
  variant = 'storefront',
  eyebrow = '',
  title,
  description,
  action = null,
  secondaryAction = null,
  note = '',
  illustration = null,
}) {
  return (
    <section id={id} className={`${styles.hero} ${styles[variant]}`}>
      <div className={styles.inner}>
        <div className={styles.copy}>
          {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.description}>{description}</p>
          {(action || secondaryAction) && (
            <div className={styles.action}>
              {action}
              {secondaryAction}
            </div>
          )}
          {note && <p className={styles.note}>{note}</p>}
        </div>
        {illustration && <div className={styles.illustration}>{illustration}</div>}
      </div>
    </section>
  )
}
