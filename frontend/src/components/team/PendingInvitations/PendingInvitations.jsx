import { useCallback, useEffect, useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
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
        showToast({ tone: 'success', message: t('We emailed a new invitation to {{email}}.', { email: invitation.email }) })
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
      showToast({ tone: 'success', message: t('The invitation for {{email}} was cancelled.', { email: invitation.email }) })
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
    { key: 'email', header: t('Email'), render: (invitation) => <span className={styles.primaryText}>{invitation.email}</span> },
    { key: 'role', header: t('Role'), width: 110, render: (invitation) => ROLE_LABELS[invitation.role] || invitation.role },
    {
      key: 'expires',
      header: t('Link valid until'),
      width: 160,
      render: (invitation) =>
        invitation.isExpired ? (
          <span className={styles.expiredTag}>{t('Expired')}</span>
        ) : (
          <span className={styles.secondaryText}>{formatEuropeanDate(invitation.expiresAt)}</span>
        ),
    },
    {
      key: 'actions',
      header: <span className="visuallyHidden">{t('Actions')}</span>,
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
            aria-label={t('Send the invitation for {{email}} again', { email: invitation.email })}
          >
            {t('Send again')}
          </Button>
          <Button
            variant="ghost"
            size="small"
            onClick={() => setInvitationToCancel(invitation)}
            disabled={busyInvitationId !== null}
            aria-label={t('Cancel the invitation for {{email}}', { email: invitation.email })}
          >
            {t('Cancel')}
          </Button>
        </div>
      ),
    },
  ]

  return (
    <section className={styles.section} aria-labelledby="pending-invitations-title">
      <h2 id="pending-invitations-title" className={styles.sectionTitle}>
        {t('Pending invitations')}
      </h2>
      <Card padding="none">
        {errorMessage ? (
          <p className={styles.errorText} role="alert">
            {t('The invitations could not be loaded: {{errorMessage}}', { errorMessage })}
          </p>
        ) : (
          <DataTable
            caption={t('Pending invitations')}
            columns={columns}
            rows={invitations}
            getRowId={(invitation) => invitation.id}
          />
        )}
      </Card>

      <ConfirmDialog
        isOpen={Boolean(invitationToCancel)}
        title={t('Cancel the invitation for {{email}}?', { email: invitationToCancel?.email ?? '' })}
        description={t('The link in it stops working straight away. You can invite them again later.')}
        confirmLabel={t('Cancel invitation')}
        cancelLabel={t('Keep it')}
        onConfirm={confirmCancel}
        onCancel={() => setInvitationToCancel(null)}
        isWorking={Boolean(invitationToCancel) && busyInvitationId === invitationToCancel?.id}
      />
      <Dialog
        isOpen={Boolean(resentLink)}
        onClose={() => setResentLink(null)}
        title={t('New invitation link')}
        description={t('For {{value}}. The old link no longer works.', { value: resentLink?.email || '' })}
        footer={
          <Button onClick={() => setResentLink(null)} data-autofocus>
            {t('Done')}
          </Button>
        }
      >
        {resentLink && (
          <div className={styles.linkStep}>
            <CodeBlock code={resentLink.link} label={t('Invitation link')} isWrapped />
            <p className={styles.secondaryText}>{t('Send this link to your teammate. It is valid for 7 days.')}</p>
          </div>
        )}
      </Dialog>
    </section>
  )
}
