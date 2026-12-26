import { PublicNavbar } from '../components/layout/PublicNavbar'
import { PublicFooter } from '../components/layout/PublicFooter'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { PUBLIC_SECTION_LINKS } from '../home/publicNavigationLinks.js'
import styles from './LegalPlaceholderPage.module.css'

// The legal text comes from the founders and is never invented (DESIGN_GUIDELINES.md §3, [TO CONFIRM]).
// Until it is supplied, the page says so plainly instead of showing made-up terms.
function LegalPlaceholderPage({ title }) {
  useDocumentTitle(title)
  return (
    <div className={styles.page}>
      <PublicNavbar links={PUBLIC_SECTION_LINKS} />
      <main className={styles.main}>
        <h1 className={styles.title}>{title}</h1>
        <p className={styles.notice}>
          This page will be published before Zenvyro leaves early access. Until then, no terms are in force beyond what
          your workspace agreement states.
        </p>
      </main>
      <PublicFooter />
    </div>
  )
}

export function PrivacyPage() {
  return <LegalPlaceholderPage title="Privacy policy" />
}

export function TermsPage() {
  return <LegalPlaceholderPage title="Terms of use" />
}
