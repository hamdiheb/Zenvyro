import { t } from '../i18n/staffTexts.js'

// The public website's section anchors, shared by the navbar, the mobile menu and the footer.
// Paths start with "/" so they also work from /privacy and /terms.
export const PUBLIC_SECTION_LINKS = [
  { label: t('Product'), href: '/#product' },
  { label: t('How it works'), href: '/#how-it-works' },
  { label: t('Features'), href: '/#features' },
  { label: t('Pricing'), href: '/#pricing' },
  { label: 'FAQ', href: '/#faq' },
]
