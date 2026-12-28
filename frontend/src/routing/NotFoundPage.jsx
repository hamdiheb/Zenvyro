import { t } from '../i18n/staffTexts.js'
import { PublicFooter } from '../components/layout/PublicFooter'
import { PublicNavbar } from '../components/layout/PublicNavbar'
import { ButtonLink } from '../components/ui/Button'
import { PUBLIC_SECTION_LINKS } from '../home/publicNavigationLinks.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import styles from './NotFoundPage.module.css'

export function NotFoundPage() {
  useDocumentTitle(t('Page not found'))
  return (
    <div className={styles.page}>
      <PublicNavbar links={PUBLIC_SECTION_LINKS} />
      <main className={styles.main}>
        <h1 className={styles.title}>{t('Page not found')}</h1>
        <p className={styles.description}>{t('The address may be mistyped, or the page has moved.')}</p>
        <ButtonLink to="/">{t('Go to the home page')}</ButtonLink>
      </main>
      <PublicFooter />
    </div>
  )
}
