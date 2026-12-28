import { useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useFocusFirstInvalidField } from '../../../hooks/useFocusFirstInvalidField.js'
import { Button } from '../../ui/Button'
import { CharacterCounter } from '../../ui/CharacterCounter'
import { Drawer } from '../../ui/Drawer'
import { TextArea } from '../../ui/TextArea'
import { TextInput } from '../../ui/TextInput'
import styles from './CannedResponseFormDrawer.module.css'

const BODY_MAXIMUM_LENGTH = 5000
// Same rule as the backend, which also lowercases the shortcut.
const SHORTCUT_PATTERN = /^[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}$/u

const readShortcut = (text) => text.trim().replace(/^\//, '').normalize('NFC')

function findFieldErrors({ shortcutText, body }) {
  /** @type {Record<string, string>} */
  const fieldErrors = {}
  if (!SHORTCUT_PATTERN.test(readShortcut(shortcutText))) {
    fieldErrors.shortcutText = t('Use 1 to 40 letters, numbers, hyphens or underscores, without spaces.')
  }
  if (!body.trim()) {
    fieldErrors.body = t('Write the text to insert.')
  } else if (body.trim().length > BODY_MAXIMUM_LENGTH) {
    fieldErrors.body = t('Text must be at most {{limit}} characters.', { limit: BODY_MAXIMUM_LENGTH })
  }
  return fieldErrors
}

// Create or edit one canned response (#222). cannedResponse is null when creating. The page keys it per opening.
export function CannedResponseFormDrawer({ cannedResponse, isOpen, onClose, onSave, onDelete }) {
  const formReference = useRef(null)
  const [formValues, setFormValues] = useState({
    shortcutText: cannedResponse?.shortcutText ?? '',
    body: cannedResponse?.body ?? '',
  })
  const [fieldErrors, setFieldErrors] = useState(/** @type {Record<string, string>} */ ({}))
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSaving, setIsSaving] = useState(false)
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  const updateField = (fieldName) => (event) => {
    setFormValues((currentValues) => ({ ...currentValues, [fieldName]: event.target.value }))
    setFieldErrors((currentErrors) => ({ ...currentErrors, [fieldName]: '' }))
  }

  const handleSubmit = async (event) => {
    event.preventDefault()
    const validationErrors = findFieldErrors(formValues)
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors)
      setFailedSubmitCount((count) => count + 1)
      return
    }
    setIsSaving(true)
    await onSave({ shortcutText: readShortcut(formValues.shortcutText), body: formValues.body.trim() })
    setIsSaving(false)
  }

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={cannedResponse ? t('Edit canned response') : t('New canned response')}
      description={t('A reply your team can insert in the inbox. They can change it before it is sent.')}
      footer={
        <>
          {cannedResponse && (
            <Button variant="danger" leadingIcon={<Trash2 size={16} aria-hidden="true" />} onClick={onDelete} disabled={isSaving} className={styles.deleteButton}>
              {t('Delete')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form="canned-response-form" isLoading={isSaving}>
            {cannedResponse ? t('Save changes') : t('Add response')}
          </Button>
        </>
      }
    >
      <form id="canned-response-form" ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label={t('Shortcut')}
          placeholder="refund"
          value={formValues.shortcutText}
          onChange={updateField('shortcutText')}
          errorMessage={fieldErrors.shortcutText}
          hint={t('Your team types / and this word in the reply box.')}
          data-autofocus
        />
        <div>
          <TextArea
            label={t('Text')}
            rows={8}
            placeholder={t('You can return any item within 30 days of delivery...')}
            value={formValues.body}
            onChange={updateField('body')}
            errorMessage={fieldErrors.body}
          />
          <div className={styles.counter}>
            <CharacterCounter currentLength={formValues.body.length} maximumLength={BODY_MAXIMUM_LENGTH} />
          </div>
        </div>
      </form>
    </Drawer>
  )
}
