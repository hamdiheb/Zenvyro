import { BrandLogo } from '../../ui/BrandLogo'
import { ButtonLink } from '../../ui/Button'
import { Footer } from '../Footer'
import styles from './PublicFooter.module.css'

// About and Contact stay out until the founders confirm the company details ([TO CONFIRM],
// DESIGN_GUIDELINES.md §4.13 and §13). Social icons too: none are shown until the accounts exist.
const PUBLIC_FOOTER_COLUMNS = [
  {
    title: 'Product',
    links: [
      { label: 'Features', href: '/#features' },
      { label: 'Rule enforcement', href: '/#rule-enforcement' },
      { label: 'How it works', href: '/#how-it-works' },
      { label: 'Pricing', href: '/#pricing' },
      { label: 'Live demo', to: '/demo-store' },
    ],
  },
  {
    title: 'Account',
    links: [
      { label: 'Sign in', to: '/sign-in' },
      { label: 'Sign up', to: '/sign-up' },
      { label: 'Accept an invitation', to: '/accept-invitation' },
    ],
  },
  {
    title: 'Company',
    links: [
      { label: 'Privacy policy', to: '/privacy' },
      { label: 'Terms of use', to: '/terms' },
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
          <p className={styles.tagline}>AI support that follows your rules.</p>
          <ButtonLink to="/sign-up" size="small">
            Start free
          </ButtonLink>
        </div>
      }
      linkColumns={PUBLIC_FOOTER_COLUMNS}
      bottomNote={`© ${new Date().getFullYear()} Zenvyro. All rights reserved.`}
    />
  )
}
