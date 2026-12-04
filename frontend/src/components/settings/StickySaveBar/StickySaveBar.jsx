import { Button } from '../../ui/Button'
import styles from './StickySaveBar.module.css'

// Appears at the bottom of a long form once something changed: Discard changes and Save.
export function StickySaveBar({ isVisible, isSaving, onDiscard, onSave }) {
  if (!isVisible) {
    return null
  }
  return (
    <div className={styles.bar} role="region" aria-label="Unsaved changes">
      <p className={styles.message}>You have unsaved changes.</p>
      <div className={styles.actions}>
        <Button variant="secondary" onClick={onDiscard} disabled={isSaving}>
          Discard changes
        </Button>
        <Button onClick={onSave} isLoading={isSaving}>
          Save
        </Button>
      </div>
    </div>
  )
}
