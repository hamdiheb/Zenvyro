import { t } from '../../../i18n/staffTexts.js'
import { Button } from '../../ui/Button'
import styles from './StickySaveBar.module.css'

// Appears at the bottom of a long form once something changed: Discard changes and Save.
export function StickySaveBar({ isVisible, isSaving, onDiscard, onSave }) {
  if (!isVisible) {
    return null
  }
  return (
    <div className={styles.bar} role="region" aria-label={t('Unsaved changes')}>
      <p className={styles.message}>{t('You have unsaved changes.')}</p>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onDiscard} disabled={isSaving}>
          {t('Discard changes')}
        </Button>
        <Button onClick={onSave} isLoading={isSaving}>
          {t('Save')}
        </Button>
      </div>
    </div>
  )
}
