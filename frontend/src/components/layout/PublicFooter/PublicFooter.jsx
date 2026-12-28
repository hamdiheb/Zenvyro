import { t } from '../../../i18n/staffTexts.js'
import { BrandLogo } from '../../ui/BrandLogo'
import { LanguageSelect } from '../../ui/LanguageSelect'
import { Footer } from '../Footer'
import styles from './PublicFooter.module.css'

// About and Contact stay out until the founders confirm the company details ([TO CONFIRM],
// DESIGN_GUIDELINES.md §4.9 and §13). Social icons too: none are shown until the accounts exist.
const PUBLIC_FOOTER_COLUMNS = [
  {
    title: t('Product'),
    links: [
      { label: t('Features'), href: '/#features' },
      { label: t('How it works'), href: '/#how-it-works' },
      { label: t('Pricing'), href: '/#pricing' },
      { label: t('Live demo'), to: '/demo-store' },
    ],
  },
  {
    title: t('Account'),
    links: [
      { label: t('Sign in'), to: '/sign-in' },
      { label: t('Sign up'), to: '/sign-up' },
      { label: t('Accept an invitation'), to: '/accept-invitation' },
    ],
  },
  {
    title: t('Company'),
    links: [
      { label: t('Privacy policy'), to: '/privacy' },
      { label: t('Terms of use'), to: '/terms' },
    ],
  },
]

// The dark footer used on every public page. The app (dashboard, inbox) has no marketing footer.
export function PublicFooter() {
  return (
    <Footer
      brandBlock={
        <div className={styles.brand}>
          <BrandLogo tone="light" />
          <p className={styles.tagline}>{t('AI support that follows your rules.')}</p>
          <div className={styles.language}>
            <LanguageSelect size="small" />
          </div>
        </div>
      }
      linkColumns={PUBLIC_FOOTER_COLUMNS}
      bottomNote={t('© {{value}} Zenvyro. All rights reserved.', { value: new Date().getFullYear() })}
    />
  )
}
