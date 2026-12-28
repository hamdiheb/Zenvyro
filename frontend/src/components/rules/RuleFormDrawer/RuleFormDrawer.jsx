import { useRef, useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { useFocusFirstInvalidField } from '../../../hooks/useFocusFirstInvalidField.js'
import { Trash2 } from 'lucide-react'
import { Button } from '../../ui/Button'
import { CharacterCounter } from '../../ui/CharacterCounter'
import { Drawer } from '../../ui/Drawer'
import { Select } from '../../ui/Select'
import { Switch } from '../../ui/Switch'
import { TextArea } from '../../ui/TextArea'
import { TextInput } from '../../ui/TextInput'
import styles from './RuleFormDrawer.module.css'

const TITLE_MAXIMUM_LENGTH = 200
const DESCRIPTION_MAXIMUM_LENGTH = 2000

export const SEVERITY_OPTIONS = [
  { value: 'low', label: t('Low') },
  { value: 'medium', label: t('Medium') },
  { value: 'high', label: t('High') },
  { value: 'critical', label: t('Critical') },
]

function findRuleFieldErrors({ title, description }) {
  /** @type {Record<string, string>} */
  const fieldErrors = {}
  if (!title.trim()) {
    fieldErrors.title = t('Give the rule a title.')
  } else if (title.trim().length > TITLE_MAXIMUM_LENGTH) {
    fieldErrors.title = t('Title must be at most {{limit}} characters.', { limit: TITLE_MAXIMUM_LENGTH })
  }
  if (!description.trim()) {
    fieldErrors.description = t('Describe what the rule asks for, in plain language.')
  } else if (description.trim().length > DESCRIPTION_MAXIMUM_LENGTH) {
    fieldErrors.description = t('Description must be at most {{limit}} characters.', { limit: DESCRIPTION_MAXIMUM_LENGTH })
  }
  return fieldErrors
}

// Create or edit one business rule in a right-side drawer. rule is null when creating.
// onSave(fields) resolves true when saved (the page closes the drawer); onDelete is only offered when editing.
// The page gives the drawer a new `key` per rule, so each opening starts from that rule's values.
// template: a starter rule whose texts fill the form of a new rule (#241).
export function RuleFormDrawer({ rule, template = null, isOpen, onClose, onSave, onDelete }) {
  const formReference = useRef(null)
  const startValues = rule ?? template
  const [formValues, setFormValues] = useState({
    title: startValues?.title ?? '',
    description: startValues?.description ?? '',
    severity: startValues?.severity ?? 'medium',
    isEnabled: rule?.isEnabled ?? true,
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
    const validationErrors = findRuleFieldErrors(formValues)
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors)
      setFailedSubmitCount((count) => count + 1)
      return
    }
    setIsSaving(true)
    await onSave({
      title: formValues.title.trim(),
      description: formValues.description.trim(),
      severity: formValues.severity,
      isEnabled: formValues.isEnabled,
    })
    setIsSaving(false)
  }

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={rule ? t('Edit rule') : t('New business rule')}
      description={t('Every reply is checked against your enabled rules before it is sent.')}
      footer={
        <>
          {rule && (
            <Button variant="danger" leadingIcon={<Trash2 size={16} aria-hidden="true" />} onClick={onDelete} disabled={isSaving} className={styles.deleteButton}>
              {t('Delete')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form="rule-form" isLoading={isSaving}>
            {rule ? t('Save changes') : t('Add rule')}
          </Button>
        </>
      }
    >
      <form id="rule-form" ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label={t('Title')}
          placeholder={t('Never guarantee delivery dates')}
          value={formValues.title}
          onChange={updateField('title')}
          errorMessage={fieldErrors.title}
          data-autofocus
        />
        <div>
          <TextArea
            label={t('Description')}
            rows={6}
            placeholder={t('Do not promise an exact delivery date. Say the latest available delivery information instead.')}
            value={formValues.description}
            onChange={updateField('description')}
            errorMessage={fieldErrors.description}
          />
          <div className={styles.counter}>
            <CharacterCounter currentLength={formValues.description.length} maximumLength={DESCRIPTION_MAXIMUM_LENGTH} />
          </div>
        </div>
        <div className={styles.field}>
          <span className={styles.fieldLabel} aria-hidden="true">
            {t('Severity')}
          </span>
          <Select
            label={t('Severity')}
            options={SEVERITY_OPTIONS}
            value={formValues.severity}
            onChange={(severity) => setFormValues((currentValues) => ({ ...currentValues, severity }))}
          />
          <p className={styles.fieldHint}>{t('High and critical rules block a reply from being sent until it is fixed.')}</p>
        </div>
        <Switch
          label={t('Rule is enabled')}
          isLabelVisible
          isChecked={formValues.isEnabled}
          onChange={(isEnabled) => setFormValues((currentValues) => ({ ...currentValues, isEnabled }))}
        />
      </form>
    </Drawer>
  )
}
