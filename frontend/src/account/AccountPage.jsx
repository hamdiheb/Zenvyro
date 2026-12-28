import { useCallback, useEffect, useState } from 'react'
import { LogOut, Monitor } from 'lucide-react'
import {
  cancelEmailChange,
  changePassword,
  endOtherSessions,
  endSession,
  getAccount,
  listSessions,
  requestEmailChange,
  updateAccountName,
} from '../api/accountApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useToast } from '../hooks/useToast.jsx'
import { describeUserAgent } from '../utils/describeUserAgent.js'
import { formatEuropeanDateTime } from '../utils/dateFormatting.js'
import { StaffPage } from '../components/layout/StaffPage'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { PasswordInput } from '../components/ui/PasswordInput'
import { RelativeTime } from '../components/ui/RelativeTime'
import { SkeletonRows } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import { findNewPasswordProblem } from '../utils/passwordRules.js'
import { NotificationsCard } from './NotificationsCard.jsx'
import { TwoStepCard } from './TwoStepCard.jsx'
import styles from './AccountPage.module.css'

const NAME_MAXIMUM_LENGTH = 120
const PASSWORD_MAXIMUM_LENGTH = 72

function describeEndedSessions(endedSessionCount) {
  if (endedSessionCount === 0) {
    return 'No other sessions were open.'
  }
  return `Signed out of ${endedSessionCount} other session${endedSessionCount === 1 ? '' : 's'}.`
}

// Account settings (#206): every staff member, whatever their role, manages their own name, email,
// notifications, password, two-step sign-in and sessions here. Opened from the user menu at the bottom of the sidebar.
export function AccountPage() {
  useDocumentTitle('Account settings')
  const [sessionsVersion, setSessionsVersion] = useState(0)
  const refreshSessions = useCallback(() => setSessionsVersion((version) => version + 1), [])

  return (
    <StaffPage title="Account settings" subtitle="Your name, sign-in email, notifications, password, two-step sign-in and where you are signed in.">
      <div className={styles.layout}>
        <NameCard />
        <EmailCard />
        <NotificationsCard />
        <PasswordCard onOtherSessionsEnded={refreshSessions} />
        <TwoStepCard onOtherSessionsEnded={refreshSessions} />
        <SessionsCard version={sessionsVersion} />
      </div>
    </StaffPage>
  )
}

function NameCard() {
  const { currentUser, updateCurrentUser } = useCurrentUser()
  const { showToast } = useToast()
  const [name, setName] = useState(currentUser?.name || '')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSaving, setIsSaving] = useState(false)
  const trimmedName = name.trim()
  const isUnchanged = trimmedName === (currentUser?.name || '')

  const submit = async (event) => {
    event.preventDefault()
    if (!trimmedName) {
      setErrorMessage('Name is required.')
      return
    }
    setIsSaving(true)
    setErrorMessage('')
    try {
      const response = await updateAccountName({ name: trimmedName })
      updateCurrentUser({ name: response.user.name })
      setName(response.user.name)
      showToast({ tone: 'success', message: 'Name saved.' })
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Card title="Name" subtitle="Shown to your team and on replies you send.">
      <form className={styles.form} onSubmit={submit}>
        <TextInput
          label="Your name"
          value={name}
          onChange={(event) => setName(event.target.value)}
          maxLength={NAME_MAXIMUM_LENGTH}
          autoComplete="name"
          errorMessage={errorMessage}
        />
        <div className={styles.actions}>
          <Button type="submit" isLoading={isSaving} disabled={isUnchanged}>
            Save name
          </Button>
        </div>
      </form>
    </Card>
  )
}

function EmailCard() {
  const { currentUser, updateCurrentUser } = useCurrentUser()
  const { showToast } = useToast()
  const [pendingEmail, setPendingEmail] = useState(null)
  const [isLoading, setIsLoading] = useState(true)
  const [loadErrorMessage, setLoadErrorMessage] = useState('')
  const [newEmail, setNewEmail] = useState('')
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [isCancelling, setIsCancelling] = useState(false)

  useEffect(() => {
    let isCancelled = false
    getAccount()
      .then((response) => {
        if (!isCancelled) {
          setPendingEmail(response.pendingEmail)
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setLoadErrorMessage(error.message)
        }
      })
      .finally(() => {
        if (!isCancelled) {
          setIsLoading(false)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [])

  const submit = async (event) => {
    event.preventDefault()
    if (!newEmail.trim() || !password) {
      return
    }
    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const response = await requestEmailChange({ email: newEmail.trim(), password })
      setNewEmail('')
      setPassword('')
      if (response.pendingEmail) {
        setPendingEmail(response.pendingEmail)
        showToast({ tone: 'success', message: `Confirmation link sent to ${response.pendingEmail.email}.` })
      } else {
        updateCurrentUser({ email: response.user.email, emailVerifiedAt: response.user.emailVerifiedAt })
        showToast({ tone: 'success', message: 'Email changed.' })
      }
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  const cancel = async () => {
    setIsCancelling(true)
    try {
      await cancelEmailChange()
      setPendingEmail(null)
      showToast({ tone: 'success', message: 'Email change cancelled. The link no longer works.' })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsCancelling(false)
    }
  }

  return (
    <Card title="Sign-in email" subtitle="You sign in with this address, and account emails go to it.">
      <p className={styles.currentValue}>
        Current email: <strong>{currentUser?.email}</strong>
      </p>
      {isLoading && <SkeletonRows rowCount={1} />}
      {loadErrorMessage && <p className={styles.errorText}>{loadErrorMessage}</p>}
      {pendingEmail && (
        <div className={styles.pendingNotice} role="status">
          <p className={styles.pendingText}>
            Waiting for confirmation: <strong>{pendingEmail.email}</strong>. Open the link we sent there to finish. Until
            then you keep signing in with your current email.
          </p>
          <Button variant="secondary" size="small" onClick={cancel} isLoading={isCancelling}>
            Cancel change
          </Button>
        </div>
      )}
      <form className={styles.form} onSubmit={submit}>
        <TextInput
          label="New email"
          type="email"
          value={newEmail}
          onChange={(event) => setNewEmail(event.target.value)}
          autoComplete="email"
          hint="We send a link to the new address. Your email only changes once you open it."
        />
        <PasswordInput
          label="Current password"
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          maxLength={PASSWORD_MAXIMUM_LENGTH}
          errorMessage={errorMessage}
        />
        <div className={styles.actions}>
          <Button type="submit" isLoading={isSubmitting} disabled={!newEmail.trim() || !password}>
            Change email
          </Button>
        </div>
      </form>
    </Card>
  )
}

function PasswordCard({ onOtherSessionsEnded }) {
  const { showToast } = useToast()
  const [currentPassword, setCurrentPassword] = useState('')
  const [newPassword, setNewPassword] = useState('')
  const [confirmedPassword, setConfirmedPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const findProblem = () => {
    const passwordProblem = findNewPasswordProblem(newPassword)
    if (passwordProblem) {
      return passwordProblem
    }
    if (newPassword !== confirmedPassword) {
      return 'The two new passwords do not match.'
    }
    return ''
  }

  const submit = async (event) => {
    event.preventDefault()
    const problem = findProblem()
    if (problem) {
      setErrorMessage(problem)
      return
    }
    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const response = await changePassword({ currentPassword, newPassword })
      setCurrentPassword('')
      setNewPassword('')
      setConfirmedPassword('')
      onOtherSessionsEnded()
      showToast({ tone: 'success', message: `Password changed. ${describeEndedSessions(response.endedSessionCount)}` })
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setIsSubmitting(false)
    }
  }

  return (
    <Card title="Password" subtitle="Changing it signs you out everywhere else. You stay signed in here.">
      <form className={styles.form} onSubmit={submit}>
        <PasswordInput
          label="Current password"
          value={currentPassword}
          onChange={(event) => setCurrentPassword(event.target.value)}
          autoComplete="current-password"
          maxLength={PASSWORD_MAXIMUM_LENGTH}
        />
        <PasswordInput
          label="New password"
          value={newPassword}
          onChange={(event) => setNewPassword(event.target.value)}
          autoComplete="new-password"
          maxLength={PASSWORD_MAXIMUM_LENGTH}
          hint="At least 8 characters, and not a common password."
        />
        <PasswordInput
          label="Repeat new password"
          value={confirmedPassword}
          onChange={(event) => setConfirmedPassword(event.target.value)}
          autoComplete="new-password"
          maxLength={PASSWORD_MAXIMUM_LENGTH}
          errorMessage={errorMessage}
        />
        <div className={styles.actions}>
          <Button type="submit" isLoading={isSubmitting} disabled={!currentPassword || !newPassword || !confirmedPassword}>
            Change password
          </Button>
        </div>
      </form>
    </Card>
  )
}

function SessionsCard({ version }) {
  const { showToast } = useToast()
  const [sessions, setSessions] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [endingSessionId, setEndingSessionId] = useState('')
  const [isEndAllOpen, setIsEndAllOpen] = useState(false)
  const [isEndingAll, setIsEndingAll] = useState(false)

  const loadSessions = useCallback(() => {
    let isCancelled = false
    listSessions()
      .then((response) => {
        if (!isCancelled) {
          setSessions(response.sessions)
          setErrorMessage('')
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

  useEffect(() => loadSessions(), [loadSessions, version])

  const endOne = async (sessionId) => {
    setEndingSessionId(sessionId)
    try {
      await endSession(sessionId)
      setSessions((currentSessions) => currentSessions.filter((session) => session.id !== sessionId))
      showToast({ tone: 'success', message: 'Signed out of that session.' })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
      loadSessions()
    } finally {
      setEndingSessionId('')
    }
  }

  const endAllOthers = async () => {
    setIsEndingAll(true)
    try {
      const response = await endOtherSessions()
      setSessions((currentSessions) => currentSessions.filter((session) => session.isCurrent))
      setIsEndAllOpen(false)
      showToast({ tone: 'success', message: describeEndedSessions(response.endedSessionCount) })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsEndingAll(false)
    }
  }

  const otherSessionCount = sessions ? sessions.filter((session) => !session.isCurrent).length : 0

  let content
  if (errorMessage) {
    content = <p className={styles.errorText}>{errorMessage}</p>
  } else if (!sessions) {
    content = <SkeletonRows rowCount={2} />
  } else {
    content = (
      <ul className={styles.sessionList} aria-label="Signed-in sessions">
        {sessions.map((session) => (
          <li key={session.id} className={styles.sessionRow}>
            <Monitor size={18} aria-hidden="true" className={styles.sessionIcon} />
            <div className={styles.sessionDetails}>
              <span className={styles.sessionDevice}>
                {describeUserAgent(session.userAgent)}
                {session.isCurrent && <span className={styles.currentTag}>This session</span>}
              </span>
              <span className={styles.sessionMeta}>
                Signed in {formatEuropeanDateTime(session.createdAt)}
                {!session.isCurrent && (
                  <>
                    {' · '}active <RelativeTime timestamp={session.lastSeenAt} />
                  </>
                )}
              </span>
            </div>
            {!session.isCurrent && (
              <Button
                variant="secondary"
                size="small"
                onClick={() => endOne(session.id)}
                isLoading={endingSessionId === session.id}
                disabled={Boolean(endingSessionId) && endingSessionId !== session.id}
              >
                Sign out
              </Button>
            )}
          </li>
        ))}
      </ul>
    )
  }

  return (
    <Card
      title="Where you are signed in"
      subtitle="Sign out of a device you no longer use or do not recognise."
      actions={
        otherSessionCount > 0 ? (
          <Button
            variant="secondary"
            size="small"
            leadingIcon={<LogOut size={16} aria-hidden="true" />}
            onClick={() => setIsEndAllOpen(true)}
          >
            Sign out all others
          </Button>
        ) : null
      }
    >
      {content}
      <ConfirmDialog
        isOpen={isEndAllOpen}
        title="Sign out of every other session?"
        description="Every other browser and device is signed out at once. You stay signed in here."
        confirmLabel="Sign out others"
        onConfirm={endAllOthers}
        onCancel={() => setIsEndAllOpen(false)}
        isWorking={isEndingAll}
      />
    </Card>
  )
}
