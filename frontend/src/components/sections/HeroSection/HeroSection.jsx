import styles from './HeroSection.module.css'

// The demo storefront's hero: copy on the left, an illustration on the right (stacked on mobile).
/** @param {{ id?: string, eyebrow?: string, title: import('react').ReactNode, description: import('react').ReactNode, action?: import('react').ReactNode, illustration?: import('react').ReactNode }} props */
export function HeroSection({
  id,
  eyebrow = '',
  title,
  description,
  action = null,
  illustration = null,
}) {
  return (
    <section id={id} className={styles.hero}>
      <div className={styles.inner}>
        <div className={styles.copy}>
          {eyebrow && <p className={styles.eyebrow}>{eyebrow}</p>}
          <h1 className={styles.title}>{title}</h1>
          <p className={styles.description}>{description}</p>
          {action && <div className={styles.action}>{action}</div>}
        </div>
        {illustration && <div className={styles.illustration}>{illustration}</div>}
      </div>
    </section>
  )
}
