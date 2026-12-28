import { TriangleAlert } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { Button, ButtonLink } from '../components/ui/Button'
import { EmptyState } from '../components/ui/EmptyState'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useReloadAfterPageLoadError } from './useReloadAfterPageLoadError.js'
import styles from './RouteErrorPage.module.css'

// Shown instead of a page that failed (#195). The error itself goes to the console and to the website telemetry
// (main.jsx), never to the screen.
export function ErrorMessage({ homePath, homeLabel }) {
  useDocumentTitle(t('Something went wrong'))
  useReloadAfterPageLoadError()
  return (
    <div role="alert">
      <EmptyState
        icon={<TriangleAlert size={24} />}
        title={t('This page stopped working')}
        description={t('Something went wrong on our side. Reload the page to try again.')}
        action={
          <div className={styles.actions}>
            <Button onClick={() => window.location.reload()}>{t('Reload the page')}</Button>
            <ButtonLink to={homePath} variant="secondary">
              {homeLabel}
            </ButtonLink>
          </div>
        }
      />
    </div>
  )
}

// For the public pages and for anything that fails outside a layout. Uses no session, which may be what failed.
export function RouteErrorPage() {
  return (
    <main className={styles.fullPage}>
      <ErrorMessage homePath="/" homeLabel={t('Go to the home page')} />
    </main>
  )
}
