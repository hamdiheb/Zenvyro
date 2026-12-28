import { useRef, useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { createInvitation } from '../../../api/usersApi.js'
import { EMAIL_PATTERN } from '../../../auth/authenticationFormValidation.js'
import { useFocusFirstInvalidField } from '../../../hooks/useFocusFirstInvalidField.js'
import { Button } from '../../ui/Button'
import { CodeBlock } from '../../ui/CodeBlock'
import { Dialog } from '../../ui/Dialog'
import { Select } from '../../ui/Select'
import { TextInput } from '../../ui/TextInput'
import styles from './InviteTeammateDialog.module.css'

const ROLE_OPTIONS = [
  { value: 'agent', label: t('Agent') },
  { value: 'admin', label: t('Admin') },
]
const ROLE_HINTS = {
  agent: t('Agents reply to customers. They cannot change rules, articles or settings.'),
  admin: t('Admins can also manage rules, articles, settings and the team.'),
}

// Two steps in one dialog: the form, then the invitation link to send. Mount it with a new key each time it
// opens so the form starts empty.
export function InviteTeammateDialog({ isOpen, onClose }) {
  const formReference = useRef(null)
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('agent')
  const [emailError, setEmailError] = useState('')
  const [submitAttempt, setSubmitAttempt] = useState(0)
  const [isSending, setIsSending] = useState(false)
  const [serverMessage, setServerMessage] = useState('')
  const [createdInvitation, setCreatedInvitation] = useState(null)
  useFocusFirstInvalidField(formReference, submitAttempt)

  const submitInvitation = async (event) => {
    event.preventDefault()
    const trimmedEmail = email.trim()
    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setEmailError(t('Enter a valid email.'))
      setSubmitAttempt((attempt) => attempt + 1)
      return
    }
    setEmailError('')
    setServerMessage('')
    setIsSending(true)
    try {
      const invitationResponse = await createInvitation({ email: trimmedEmail, role })
      setCreatedInvitation({ email: trimmedEmail, link: invitationResponse.invitationLink || '' })
    } catch (error) {
      setServerMessage(error.message)
    } finally {
      setIsSending(false)
    }
  }

  if (createdInvitation) {
    return (
      <Dialog
        isOpen={isOpen}
        onClose={onClose}
        title={createdInvitation.link ? t('Invitation created') : t('Invitation sent')}
        description={t('For {{email}}.', { email: createdInvitation.email })}
        footer={
          <Button onClick={onClose} data-autofocus>
            {t('Done')}
          </Button>
        }
      >
        {createdInvitation.link ? (
          <div className={styles.linkStep}>
            <CodeBlock code={createdInvitation.link} label={t('Invitation link')} isWrapped />
            <p className={styles.note}>{t('Send this link to your teammate. It is valid for 7 days.')}</p>
          </div>
        ) : (
          <p className={styles.note}>
            {t('We emailed the invitation to {{email}}. The link in it is valid for 7 days. If it does not arrive, ask them to check their spam folder, or invite them again to send a new one.', { email: createdInvitation.email })}
          </p>
        )}
      </Dialog>
    )
  }

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t('Invite teammate')}
      description={t('They will get a link to set their name and password.')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSending}>
            {t('Cancel')}
          </Button>
          <Button type="submit" form="invite-teammate-form" isLoading={isSending}>
            {t('Create invitation')}
          </Button>
        </>
      }
    >
      <form id="invite-teammate-form" ref={formReference} className={styles.form} onSubmit={submitInvitation} noValidate>
        <TextInput
          label={t('Email')}
          type="email"
          autoComplete="off"
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          errorMessage={emailError}
          data-autofocus
        />
        <div className={styles.roleField}>
          <span className={styles.roleLabel}>{t('Role')}</span>
          <Select label={t('Role')} options={ROLE_OPTIONS} value={role} onChange={setRole} />
          <p className={styles.note}>{ROLE_HINTS[role]}</p>
        </div>
        {serverMessage && (
          <p className={styles.serverError} role="alert">
            {serverMessage}
          </p>
        )}
      </form>
    </Dialog>
  )
}
