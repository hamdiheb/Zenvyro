import { useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useFocusFirstInvalidField } from '../../../hooks/useFocusFirstInvalidField.js'
import { Button } from '../../ui/Button'
import { Drawer } from '../../ui/Drawer'
import { LabelChip } from '../../ui/LabelChip'
import { TextInput } from '../../ui/TextInput'
import styles from './LabelFormDrawer.module.css'

const NAME_MAXIMUM_LENGTH = 40

// Create or edit one label (#229). label is null when creating. The page keys it per opening.
export function LabelFormDrawer({ label, defaultColorHex, isOpen, onClose, onSave, onDelete }) {
  const formReference = useRef(null)
  const [name, setName] = useState(label?.name ?? '')
  const [colorHex, setColorHex] = useState(label?.colorHex ?? defaultColorHex)
  const [nameError, setNameError] = useState('')
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSaving, setIsSaving] = useState(false)
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  const handleSubmit = async (event) => {
    event.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setNameError(t('Give the label a name.'))
      setFailedSubmitCount((count) => count + 1)
      return
    }
    setIsSaving(true)
    await onSave({ name: trimmedName, colorHex })
    setIsSaving(false)
  }

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={label ? t('Edit label') : t('New label')}
      description={label ? t('The change shows on every conversation that has this label.') : t('Your team adds labels to conversations in the inbox.')}
      footer={
        <>
          {label && (
            <Button variant="danger" leadingIcon={<Trash2 size={16} aria-hidden="true" />} onClick={onDelete} disabled={isSaving} className={styles.deleteButton}>
              {t('Delete')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form="label-form" isLoading={isSaving}>
            {label ? t('Save changes') : t('Add label')}
          </Button>
        </>
      }
    >
      <form id="label-form" ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label={t('Name')}
          placeholder={t('Refund')}
          value={name}
          maxLength={NAME_MAXIMUM_LENGTH}
          onChange={(event) => {
            setName(event.target.value)
            setNameError('')
          }}
          errorMessage={nameError}
          data-autofocus
        />
        <label className={styles.colorField}>
          {t('Colour')}
          <input type="color" className={styles.colorPicker} value={colorHex.toLowerCase()} onChange={(event) => setColorHex(event.target.value)} />
        </label>
        <div>
          <LabelChip name={name.trim() || t('Preview')} colorHex={colorHex} />
        </div>
      </form>
    </Drawer>
  )
}
