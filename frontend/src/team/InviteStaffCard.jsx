import { useState } from 'react'
import { Check, Copy, Mail, UserPlus } from 'lucide-react'
import { inviteStaffMember } from '../api/usersApi.js'
import { useToast } from '../hooks/useToast.jsx'
import { isValidEmailText } from '../auth/authenticationFormValidation.js'
import { Card } from '../components/ui/Card'
import { TextInput } from '../components/ui/TextInput'
import { Select } from '../components/ui/Select'
import { Button } from '../components/ui/Button'
import { ASSIGNABLE_ROLE_OPTIONS, ROLE_LABELS } from './staffRoles.js'
import styles from './TeamPage.module.css'

// European date, for example 11/12/2026.
function formatExpiryDate(timestamp) {
  return new Date(timestamp).toLocaleDateString('en-GB')
}

// Shown after an invitation is created while no mail provider is set: the admin copies the link and
// shares it with the invitee. The link works once and expires.
function InvitationLinkPanel({ invitation, invitationLink }) {
  const { showToast } = useToast()
  const [isCopied, setIsCopied] = useState(false)

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(invitationLink)
      setIsCopied(true)
      setTimeout(() => setIsCopied(false), 2000)
    } catch {
      showToast({ tone: 'error', message: 'Could not copy. Select the link and copy it by hand.' })
    }
  }

  return (
    <div className={styles.linkPanel} role="status">
      <p className={styles.linkPanelText}>
        Share this link with <strong>{invitation.email}</strong>. They join as{' '}
        {ROLE_LABELS[invitation.role].toLowerCase()}. The link works once and expires on{' '}
        {formatExpiryDate(invitation.expiresAt)}.
      </p>
      <div className={styles.linkRow}>
        <TextInput
          label="Invitation link"
          value={invitationLink}
          readOnly
          onFocus={(event) => event.target.select()}
          className={styles.linkInput}
        />
        <Button
          variant="secondary"
          leadingIcon={isCopied ? <Check size={16} /> : <Copy size={16} />}
          onClick={copyLink}
        >
          {isCopied ? 'Copied' : 'Copy link'}
        </Button>
      </div>
    </div>
  )
}

export function InviteStaffCard() {
  const { showToast } = useToast()
  const [email, setEmail] = useState('')
  const [role, setRole] = useState('agent')
  const [emailError, setEmailError] = useState('')
  const [formError, setFormError] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [createdInvitation, setCreatedInvitation] = useState(null)

  const handleSubmit = async (event) => {
    event.preventDefault()
    if (!isValidEmailText(email)) {
      setEmailError('Enter a valid email.')
      return
    }
    setIsSubmitting(true)
    setFormError('')
    try {
      const { invitation, invitationLink } = await inviteStaffMember({ email: email.trim(), role })
      if (invitationLink) {
        setCreatedInvitation({ invitation, invitationLink })
      } else {
        setCreatedInvitation(null)
        showToast({ tone: 'success', message: `Invitation sent to ${invitation.email}.` })
      }
      setEmail('')
    } catch (error) {
      setCreatedInvitation(null)
      setFormError(error.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Card
      title="Invite a teammate"
      subtitle="Agents answer customers. Admins can also manage the team and the AI settings."
    >
      <form className={styles.inviteForm} onSubmit={handleSubmit} noValidate>
        <TextInput
          label="Email"
          type="email"
          autoComplete="off"
          placeholder="teammate@company.com"
          leadingIcon={<Mail size={16} />}
          value={email}
          onChange={(event) => {
            setEmail(event.target.value)
            setEmailError('')
            setFormError('')
          }}
          errorMessage={emailError}
          className={styles.inviteEmail}
        />
        <div className={styles.inviteRole}>
          <span className={styles.fieldLabel} aria-hidden="true">
            Role
          </span>
          <Select label="Role" options={ASSIGNABLE_ROLE_OPTIONS} value={role} onChange={setRole} />
        </div>
        <Button type="submit" leadingIcon={<UserPlus size={16} />} isLoading={isSubmitting} className={styles.inviteButton}>
          Send invitation
        </Button>
      </form>
      {formError && (
        <p className={styles.formError} role="alert">
          {formError}
        </p>
      )}
      {createdInvitation && <InvitationLinkPanel {...createdInvitation} />}
    </Card>
  )
}
