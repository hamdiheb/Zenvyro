import { Link } from 'react-router-dom'
import { t } from '../../../i18n/staffTexts.js'
import { BrandLogo } from '../../ui/BrandLogo'
import { StruckDraft } from '../CorrectionDemo'
import styles from './AuthCardSection.module.css'

// The sign-in, sign-up and invitation frame. Desktop: the form card on the left and the correction
// on dark ink on the right: an agent's draft with the risky promises struck out. Mobile shows only the form card.
/** @param {{ title: import('react').ReactNode, description?: import('react').ReactNode, footer?: import('react').ReactNode, children?: import('react').ReactNode }} props */
export function AuthCardSection({ title, description, footer = null, children }) {
  return (
    <div className={styles.page}>
      <section className={styles.formSide}>
        <div className={styles.card}>
          <Link to="/" className={styles.logoRow} aria-label={t('Zenvyro home')}>
            <BrandLogo size="large" />
          </Link>
          <h1 className={styles.title}>{title}</h1>
          {description && <p className={styles.description}>{description}</p>}
          <div className={styles.body}>{children}</div>
          {footer && <div className={styles.footer}>{footer}</div>}
        </div>
      </section>

      <aside className={styles.brandPanel} aria-hidden="true">
        <div className={styles.brandContent}>
          <StruckDraft tone="dark" hasRuleNumbers={false} className={styles.quote} />
          <p className={styles.quoteNote}>{t('Zenvyro catches promises like these before your customer reads them.')}</p>
        </div>
      </aside>
    </div>
  )
}
