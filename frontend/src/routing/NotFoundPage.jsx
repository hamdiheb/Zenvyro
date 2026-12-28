import { PublicFooter } from '../components/layout/PublicFooter'
import { PublicNavbar } from '../components/layout/PublicNavbar'
import { ButtonLink } from '../components/ui/Button'
import { PUBLIC_SECTION_LINKS } from '../home/publicNavigationLinks.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import styles from './NotFoundPage.module.css'

export function NotFoundPage() {
  useDocumentTitle('Page not found')
  return (
    <div className={styles.page}>
      <PublicNavbar links={PUBLIC_SECTION_LINKS} />
      <main className={styles.main}>
        <h1 className={styles.title}>Page not found</h1>
        <p className={styles.description}>The address may be mistyped, or the page has moved.</p>
        <ButtonLink to="/">Go to the home page</ButtonLink>
      </main>
      <PublicFooter />
    </div>
  )
}
