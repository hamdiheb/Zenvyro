import { useRef, useState } from 'react'
import { Trash2 } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useFocusFirstInvalidField } from '../../../hooks/useFocusFirstInvalidField.js'
import { Button } from '../../ui/Button'
import { Drawer } from '../../ui/Drawer'
import { TextInput } from '../../ui/TextInput'
import styles from './TeamFormDrawer.module.css'

const NAME_MAXIMUM_LENGTH = 60

// Create or edit one team (#230). team is null when creating. The card keys it per opening.
export function TeamFormDrawer({ team, members, isOpen, onClose, onSave, onDelete }) {
  const formReference = useRef(null)
  const [name, setName] = useState(team?.name ?? '')
  const [memberIds, setMemberIds] = useState(() => new Set(team?.memberIds ?? []))
  const [nameError, setNameError] = useState('')
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSaving, setIsSaving] = useState(false)
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  const toggleMember = (memberId) =>
    setMemberIds((current) => {
      const next = new Set(current)
      if (!next.delete(memberId)) {
        next.add(memberId)
      }
      return next
    })

  const handleSubmit = async (event) => {
    event.preventDefault()
    const trimmedName = name.trim()
    if (!trimmedName) {
      setNameError(t('Give the team a name.'))
      setFailedSubmitCount((count) => count + 1)
      return
    }
    setIsSaving(true)
    // Someone removed from the workspace in the meantime is no longer in the list, so they are not sent.
    await onSave({ name: trimmedName, memberIds: members.filter(({ id }) => memberIds.has(id)).map(({ id }) => id) })
    setIsSaving(false)
  }

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={team ? t('Edit team') : t('New team')}
      description={t('Conversations can be given to a team in the inbox. One person can be in several teams.')}
      footer={
        <>
          {team && (
            <Button variant="danger" leadingIcon={<Trash2 size={16} aria-hidden="true" />} onClick={onDelete} disabled={isSaving} className={styles.deleteButton}>
              {t('Delete')}
            </Button>
          )}
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form="team-form" isLoading={isSaving}>
            {team ? t('Save changes') : t('Add team')}
          </Button>
        </>
      }
    >
      <form id="team-form" ref={formReference} className={styles.form} onSubmit={handleSubmit} noValidate>
        <TextInput
          label={t('Name')}
          placeholder={t('Billing')}
          value={name}
          maxLength={NAME_MAXIMUM_LENGTH}
          onChange={(event) => {
            setName(event.target.value)
            setNameError('')
          }}
          errorMessage={nameError}
          data-autofocus
        />
        <fieldset className={styles.members}>
          <legend className={styles.legend}>{t('People in this team')}</legend>
          {members.map((member) => (
            <label key={member.id} className={styles.member}>
              <input type="checkbox" checked={memberIds.has(member.id)} onChange={() => toggleMember(member.id)} />
              {member.name}
            </label>
          ))}
        </fieldset>
      </form>
    </Drawer>
  )
}
