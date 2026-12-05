import styles from './TrustStripSection.module.css'

// One line under the hero. customerLogos stays empty until real, consented logos exist
// ([TO CONFIRM] in DESIGN_GUIDELINES.md §4.3): the row only renders when it has logos.
// customerLogos: [{ name, imageUrl }], shown greyscale.
export function TrustStripSection({ statement, customerLogos = [] }) {
  return (
    <section className={styles.trustStrip} aria-label="Who Zenvyro is for">
      <p className={styles.statement}>{statement}</p>
      {customerLogos.length > 0 && (
        <ul className={styles.logos}>
          {customerLogos.map((customerLogo) => (
            <li key={customerLogo.name}>
              <img src={customerLogo.imageUrl} alt={customerLogo.name} className={styles.logo} />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
