import { useEffect } from 'react'
import { useBlocker } from 'react-router-dom'
import { t } from '../../../i18n/staffTexts.js'
import { ConfirmDialog } from '../../ui/ConfirmDialog'

// Put this in a page with a form. While hasUnsavedChanges is true, leaving for another page asks first, and so does
// closing or reloading the tab (the browser shows its own question there).
export function UnsavedChangesPrompt({ hasUnsavedChanges }) {
  const blocker = useBlocker(
    ({ currentLocation, nextLocation }) => hasUnsavedChanges && currentLocation.pathname !== nextLocation.pathname,
  )

  useEffect(() => {
    if (!hasUnsavedChanges) {
      return undefined
    }
    const warnBeforeLeaving = (event) => event.preventDefault()
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [hasUnsavedChanges])

  return (
    <ConfirmDialog
      isOpen={blocker.state === 'blocked'}
      title={t('Leave without saving?')}
      description={t('Your changes on this page are not saved yet and will be lost.')}
      confirmLabel={t('Leave without saving')}
      cancelLabel={t('Stay on this page')}
      onConfirm={() => blocker.proceed()}
      onCancel={() => blocker.reset()}
    />
  )
}
