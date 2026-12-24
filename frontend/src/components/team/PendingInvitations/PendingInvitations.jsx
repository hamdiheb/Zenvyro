import { useCallback, useEffect, useState } from 'react'
import { cancelInvitation, listInvitations, resendInvitation } from '../../../api/usersApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { formatEuropeanDate } from '../../../utils/dateFormatting.js'
import { ROLE_LABELS } from '../../../utils/staffRoles.js'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { CodeBlock } from '../../ui/CodeBlock'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { DataTable } from '../../ui/DataTable'
import { Dialog } from '../../ui/Dialog'
import styles from './PendingInvitations.module.css'

// Invitations not accepted yet (#207), for owners and admins. Each can be sent again (new link, new expiry; the old
// link stops working) or cancelled. Hidden while there are none. reloadKey: change it to load the list again,
// for example after a new invitation.
export function PendingInvitations({ reloadKey = 0 }) {
  const { showToast } = useToast()
  const [invitations, setInvitations] = useState([])
  const [errorMessage, setErrorMessage] = useState('')
  const [busyInvitationId, setBusyInvitationId] = useState(null)
  const [invitationToCancel, setInvitationToCancel] = useState(null)
  const [resentLink, setResentLink] = useState(null)

  const loadInvitations = useCallback(async () => {
    try {
      const invitationsResponse = await listInvitations()
      setInvitations(invitationsResponse.invitations)
      setErrorMessage('')
    } catch (error) {
      setErrorMessage(error.message)
    }
  }, [])

  useEffect(() => {
    const loadId = setTimeout(loadInvitations, 0)
    return () => clearTimeout(loadId)
  }, [loadInvitations, reloadKey])

  const resend = async (invitation) => {
    setBusyInvitationId(invitation.id)
    try {
      const resendResponse = await resendInvitation(invitation.id)
      if (resendResponse.invitationLink) {
        setResentLink({ email: invitation.email, link: resendResponse.invitationLink })
      } else {
        showToast({ tone: 'success', message: `We emailed a new invitation to ${invitation.email}.` })
      }
      await loadInvitations()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setBusyInvitationId(null)
    }
  }

  const confirmCancel = async () => {
    const invitation = invitationToCancel
    setBusyInvitationId(invitation.id)
    try {
      await cancelInvitation(invitation.id)
      showToast({ tone: 'success', message: `The invitation for ${invitation.email} was cancelled.` })
      setInvitationToCancel(null)
      await loadInvitations()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
      setInvitationToCancel(null)
      await loadInvitations()
    } finally {
      setBusyInvitationId(null)
    }
  }

  if (invitations.length === 0 && !errorMessage) {
    return null
  }

  const columns = [
    { key: 'email', header: 'Email', render: (invitation) => <span className={styles.primaryText}>{invitation.email}</span> },
    { key: 'role', header: 'Role', width: 110, render: (invitation) => ROLE_LABELS[invitation.role] || invitation.role },
    {
      key: 'expires',
      header: 'Link valid until',
      width: 160,
      render: (invitation) =>
        invitation.isExpired ? (
          <span className={styles.expiredTag}>Expired</span>
        ) : (
          <span className={styles.secondaryText}>{formatEuropeanDate(invitation.expiresAt)}</span>
        ),
    },
    {
      key: 'actions',
      header: <span className="visuallyHidden">Actions</span>,
      width: 200,
      align: 'end',
      render: (invitation) => (
        <div className={styles.actions}>
          <Button
            variant="ghost"
            size="small"
            onClick={() => resend(invitation)}
            isLoading={busyInvitationId === invitation.id && !invitationToCancel}
            disabled={busyInvitationId !== null}
            aria-label={`Send the invitation for ${invitation.email} again`}
          >
            Send again
          </Button>
          <Button
            variant="ghost"
            size="small"
            onClick={() => setInvitationToCancel(invitation)}
            disabled={busyInvitationId !== null}
            aria-label={`Cancel the invitation for ${invitation.email}`}
          >
            Cancel
          </Button>
        </div>
      ),
    },
  ]

  return (
    <section className={styles.section} aria-labelledby="pending-invitations-title">
      <h2 id="pending-invitations-title" className={styles.sectionTitle}>
        Pending invitations
      </h2>
      <Card padding="none">
        {errorMessage ? (
          <p className={styles.errorText} role="alert">
            The invitations could not be loaded: {errorMessage}
          </p>
        ) : (
          <DataTable
            caption="Pending invitations"
            columns={columns}
            rows={invitations}
            getRowId={(invitation) => invitation.id}
          />
        )}
      </Card>

      <ConfirmDialog
        isOpen={Boolean(invitationToCancel)}
        title={`Cancel the invitation for ${invitationToCancel?.email || 'this person'}?`}
        description="The link in it stops working straight away. You can invite them again later."
        confirmLabel="Cancel invitation"
        cancelLabel="Keep it"
        onConfirm={confirmCancel}
        onCancel={() => setInvitationToCancel(null)}
        isWorking={Boolean(invitationToCancel) && busyInvitationId === invitationToCancel?.id}
      />
      <Dialog
        isOpen={Boolean(resentLink)}
        onClose={() => setResentLink(null)}
        title="New invitation link"
        description={`For ${resentLink?.email || ''}. The old link no longer works.`}
        footer={
          <Button onClick={() => setResentLink(null)} data-autofocus>
            Done
          </Button>
        }
      >
        {resentLink && (
          <div className={styles.linkStep}>
            <CodeBlock code={resentLink.link} label="Invitation link" isWrapped />
            <p className={styles.secondaryText}>Send this link to your teammate. It is valid for 7 days.</p>
          </div>
        )}
      </Dialog>
    </section>
  )
}
