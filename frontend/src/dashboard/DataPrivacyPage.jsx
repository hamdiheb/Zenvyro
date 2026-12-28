import { useEffect, useState } from 'react'
import { ShieldCheck, Trash2 } from 'lucide-react'
import { t, tags } from '../i18n/staffTexts.js'
import {
  cancelWorkspaceDeletion,
  getWorkspaceDeletion,
  listDataRequests,
  scheduleWorkspaceDeletion,
} from '../api/dataRequestsApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useToast } from '../hooks/useToast.jsx'
import { isStaffManager } from '../utils/staffRoles.js'
import { formatEuropeanDate, formatEuropeanDateTime } from '../utils/dateFormatting.js'
import { formatMonths } from '../utils/formatMonths.js'
import { StaffPage } from '../components/layout/StaffPage'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { DataTable } from '../components/ui/DataTable'
import { Dialog } from '../components/ui/Dialog'
import { EmptyState } from '../components/ui/EmptyState'
import { PasswordInput } from '../components/ui/PasswordInput'
import { SkeletonRows } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import { ConversationRetentionCard } from './ConversationRetentionCard.jsx'
import styles from './DataPrivacyPage.module.css'

const WORD_STYLES = {
  b: (words) => <strong>{words}</strong>,
  i: (words) => <em>{words}</em>,
}
const ACTION_LABELS = {
  customer_exported: t('Customer data exported'),
  customer_deleted: t('Customer deleted'),
  workspace_deletion_scheduled: t('Workspace deletion requested'),
  workspace_deletion_cancelled: t('Workspace deletion cancelled'),
  workspace_deleted: t('Workspace deleted'),
  conversation_retention_changed: t('Keeping time changed'),
}

function describeActor(entry) {
  if (entry.actorName) {
    return entry.actorName
  }
  return entry.actorUserId ? t('Former team member') : t('Automatic')
}

function describeDetails(entry) {
  const { conversationCount, messageCount, deletionDueAt, fromMonths, toMonths } = entry.details || {}
  if (toMonths !== undefined) {
    return t('From {{fromMonths}} to {{toMonths}}', { fromMonths: formatMonths(fromMonths), toMonths: formatMonths(toMonths) })
  }
  if (deletionDueAt) {
    return t('Due {{deletionDueAt}}', { deletionDueAt: formatEuropeanDate(deletionDueAt) })
  }
  if (conversationCount !== undefined) {
    const conversations = conversationCount === 1 ? t('1 conversation') : t('{{conversationCount}} conversations', { conversationCount })
    return `${conversations}, ${messageCount === 1 ? t('1 message') : t('{{messageCount}} messages', { messageCount })}`
  }
  return ''
}

const LOG_COLUMNS = [
  { key: 'createdAt', header: t('When'), width: '170px', render: (entry) => formatEuropeanDateTime(entry.createdAt) },
  { key: 'action', header: t('What'), render: (entry) => ACTION_LABELS[entry.action] || entry.action },
  { key: 'actor', header: t('By'), render: describeActor },
  {
    key: 'customer',
    header: t('Customer ID'),
    render: (entry) => (entry.customerId ? <code className={styles.customerId}>{entry.customerId}</code> : ''),
  },
  { key: 'details', header: t('Details'), render: describeDetails },
]

// Data and privacy (#203): how to answer a customer's data request, the log of exports and deletions, and
// workspace deletion (owner only, 14 days later unless cancelled). Owners and admins only.
export function DataPrivacyPage() {
  useDocumentTitle(t('Data and privacy'))
  const { currentUser } = useCurrentUser()
  // Counts up when a change here adds a log entry, so the log loads again.
  const [logVersion, setLogVersion] = useState(0)
  const isOwner = currentUser?.role === 'owner'

  return (
    <StaffPage title={t('Data and privacy')} subtitle={t('Answer data requests and see who exported or deleted what.')}>
      {isStaffManager(currentUser) ? (
        <div className={styles.layout}>
          <Card title={t('When a customer asks about their data')}>
            <ul className={styles.steps}>
              <li>
                {tags(t('<b>For a copy of their data:</b> open one of their conversations, then use <i>Export data</i> in the Customer data card. Check the file before you send it: it includes internal notes and AI data.'), WORD_STYLES)}
              </li>
              <li>
                {tags(t('<b>To be erased:</b> use <i>Delete customer</i> in the same card. Their conversations, messages, notes and AI data are deleted at once and cannot be recovered.'), WORD_STYLES)}
              </li>
              <li>{t('Every export and deletion is recorded below and kept for 2 years. Backups are cleared within 30 days.')}</li>
            </ul>
          </Card>
          <ConversationRetentionCard isOwner={isOwner} onChanged={() => setLogVersion((version) => version + 1)} />
          <DataRequestLogCard key={logVersion} />
          <WorkspaceDeletionCard isOwner={isOwner} />
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={<ShieldCheck size={24} />}
            title={t('Only owners and admins can manage data requests')}
            description={t('If a customer asks for their data or for it to be deleted, pass the request to an owner or admin.')}
          />
        </Card>
      )}
    </StaffPage>
  )
}

function DataRequestLogCard() {
  const [entries, setEntries] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')

  useEffect(() => {
    let isCancelled = false
    listDataRequests()
      .then((response) => {
        if (!isCancelled) {
          setEntries(response.entries)
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setErrorMessage(error.message)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [])

  let content
  if (errorMessage) {
    content = <p className={styles.errorText}>{errorMessage}</p>
  } else if (!entries) {
    content = <SkeletonRows rowCount={3} />
  } else if (entries.length === 0) {
    content = <p className={styles.note}>{t('Nothing recorded yet.')}</p>
  } else {
    content = <DataTable caption={t('Data request log')} columns={LOG_COLUMNS} rows={entries} getRowId={(entry) => entry.id} />
  }

  return (
    <Card title={t('Data request log')} subtitle={t('The newest 100 entries. Names, emails and messages are never stored here.')}>
      {content}
    </Card>
  )
}

function WorkspaceDeletionCard({ isOwner }) {
  const { businessName, setWorkspaceDeletionDueAt } = useCurrentUser()
  const { showToast } = useToast()
  const [deletion, setDeletion] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [isScheduleOpen, setIsScheduleOpen] = useState(false)
  const [isCancelConfirmOpen, setIsCancelConfirmOpen] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)

  useEffect(() => {
    let isCancelled = false
    getWorkspaceDeletion()
      .then((response) => {
        if (!isCancelled) {
          setDeletion(response.deletion)
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setErrorMessage(error.message)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [])

  const applyDeletion = (nextDeletion) => {
    setDeletion(nextDeletion)
    setWorkspaceDeletionDueAt(nextDeletion.deletionDueAt)
  }

  const cancelDeletion = async () => {
    setIsCancelling(true)
    try {
      const response = await cancelWorkspaceDeletion()
      applyDeletion(response.deletion)
      setIsCancelConfirmOpen(false)
      showToast({ tone: 'success', message: t('Deletion cancelled. The chat widget is back on.') })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsCancelling(false)
    }
  }

  let content
  if (errorMessage) {
    content = <p className={styles.errorText}>{errorMessage}</p>
  } else if (!deletion) {
    content = <SkeletonRows rowCount={1} />
  } else if (deletion.deletionDueAt) {
    content = (
      <>
        <p className={styles.dangerText}>
          {tags(t('This workspace will be permanently deleted on <b>{{deletionDueAt}}</b>. The chat widget is off until then.', { deletionDueAt: formatEuropeanDate(deletion.deletionDueAt) }), WORD_STYLES)}
        </p>
        {isOwner ? (
          <Button variant="secondary" onClick={() => setIsCancelConfirmOpen(true)}>
            {t('Cancel deletion')}
          </Button>
        ) : (
          <p className={styles.note}>{t('Only the owner can cancel it.')}</p>
        )}
      </>
    )
  } else {
    content = (
      <>
        <p className={styles.note}>
          {t('Deletes the workspace and everything in it: team, customers, conversations, rules, articles and settings. It happens 14 days after you ask. Until then the chat widget is off and you can cancel.')}
        </p>
        {isOwner ? (
          <Button variant="danger" leadingIcon={<Trash2 size={16} aria-hidden="true" />} onClick={() => setIsScheduleOpen(true)}>
            {t('Delete workspace')}
          </Button>
        ) : (
          <p className={styles.note}>{t('Only the owner can delete the workspace.')}</p>
        )}
      </>
    )
  }

  return (
    <Card title={t('Delete workspace')}>
      {content}
      {isOwner && (
        <ScheduleDeletionDialog
          isOpen={isScheduleOpen}
          businessName={businessName}
          onClose={() => setIsScheduleOpen(false)}
          onScheduled={(nextDeletion) => {
            applyDeletion(nextDeletion)
            setIsScheduleOpen(false)
            showToast({ tone: 'success', message: t('Workspace scheduled for deletion on {{deletionDueAt}}.', { deletionDueAt: formatEuropeanDate(nextDeletion.deletionDueAt) }) })
          }}
        />
      )}
      <ConfirmDialog
        isOpen={isCancelConfirmOpen}
        title={t('Cancel the deletion?')}
        description={t('The workspace stays, and the chat widget starts working again on your website.')}
        confirmLabel={t('Cancel deletion')}
        onConfirm={cancelDeletion}
        onCancel={() => setIsCancelConfirmOpen(false)}
        isWorking={isCancelling}
      />
    </Card>
  )
}

function ScheduleDeletionDialog({ isOpen, businessName, onClose, onScheduled }) {
  const [typedName, setTypedName] = useState('')
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const isNameTyped = typedName.trim() === businessName.trim()

  const close = () => {
    if (isSubmitting) {
      return
    }
    setTypedName('')
    setPassword('')
    setErrorMessage('')
    onClose()
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!isNameTyped || !password) {
      return
    }
    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const response = await scheduleWorkspaceDeletion({ businessName: typedName, password })
      setTypedName('')
      setPassword('')
      onScheduled(response.deletion)
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      title={t('Delete this workspace?')}
      description={t('In 14 days the workspace and all its data are permanently deleted. Until then the chat widget is off and you can cancel. We email you to confirm.')}
    >
      <form className={styles.dialogForm} onSubmit={submit}>
        <TextInput
          label={t('Type "{{businessName}}" to confirm', { businessName })}
          value={typedName}
          onChange={(event) => setTypedName(event.target.value)}
          autoComplete="off"
          data-autofocus
        />
        <PasswordInput
          label={t('Your password')}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          errorMessage={errorMessage}
        />
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={close} disabled={isSubmitting}>
            {t('Keep workspace')}
          </Button>
          <Button type="submit" variant="danger" isLoading={isSubmitting} disabled={!isNameTyped || !password}>
            {t('Delete in 14 days')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
