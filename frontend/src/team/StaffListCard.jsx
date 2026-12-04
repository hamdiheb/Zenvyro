import { useEffect, useState } from 'react'
import { Trash2, Users } from 'lucide-react'
import { changeStaffMemberRole, listStaffMembers, removeStaffMember } from '../api/usersApi.js'
import { useToast } from '../hooks/useToast.jsx'
import { Card } from '../components/ui/Card'
import { Avatar } from '../components/ui/Avatar'
import { Select } from '../components/ui/Select'
import { IconButton } from '../components/ui/IconButton'
import { Button } from '../components/ui/Button'
import { Spinner } from '../components/ui/Spinner'
import { EmptyState } from '../components/ui/EmptyState'
import { ASSIGNABLE_ROLE_OPTIONS, ROLE_LABELS } from './staffRoles.js'
import styles from './TeamPage.module.css'

// The owner and the signed-in user are shown read-only: the API refuses to change or remove them.
function StaffMemberRow({ staffMember, isCurrentUser, isBusy, onChangeRole, onRemove }) {
  const isEditable = staffMember.role !== 'owner' && !isCurrentUser

  return (
    <li className={styles.staffRow}>
      <Avatar name={staffMember.name} />
      <div className={styles.staffIdentity}>
        <p className={styles.staffName}>
          {staffMember.name}
          {isCurrentUser && <span className={styles.youTag}>You</span>}
        </p>
        <p className={styles.staffEmail}>{staffMember.email}</p>
      </div>
      {isEditable ? (
        <div className={styles.staffActions}>
          <Select
            label={`Role of ${staffMember.name}`}
            size="small"
            options={ASSIGNABLE_ROLE_OPTIONS}
            value={staffMember.role}
            onChange={(nextRole) => onChangeRole(staffMember, nextRole)}
            disabled={isBusy}
          />
          <IconButton label={`Remove ${staffMember.name}`} onClick={() => onRemove(staffMember)} disabled={isBusy}>
            <Trash2 size={16} aria-hidden="true" />
          </IconButton>
        </div>
      ) : (
        <span className={styles.roleText}>{ROLE_LABELS[staffMember.role]}</span>
      )}
    </li>
  )
}

export function StaffListCard({ currentUserId }) {
  const { showToast } = useToast()
  const [staffMembers, setStaffMembers] = useState([])
  const [isLoading, setIsLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [busyUserId, setBusyUserId] = useState(null)
  // Bumping this re-runs the load effect ("Try again").
  const [loadAttempt, setLoadAttempt] = useState(0)

  useEffect(() => {
    let isCancelled = false
    listStaffMembers()
      .then(({ users }) => {
        if (!isCancelled) {
          setStaffMembers(users)
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setLoadError(error.message)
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
  }, [loadAttempt])

  const retryLoad = () => {
    setIsLoading(true)
    setLoadError('')
    setLoadAttempt((attempt) => attempt + 1)
  }

  const handleChangeRole = async (staffMember, nextRole) => {
    const isConfirmed = window.confirm(
      `Make ${staffMember.name} ${ROLE_LABELS[nextRole].toLowerCase()}? They will be signed out and need to sign in again.`,
    )
    if (!isConfirmed) {
      return
    }
    setBusyUserId(staffMember.id)
    try {
      const { user } = await changeStaffMemberRole({ userId: staffMember.id, role: nextRole })
      setStaffMembers((currentMembers) => currentMembers.map((member) => (member.id === user.id ? user : member)))
      showToast({ tone: 'success', message: `${user.name} is now ${ROLE_LABELS[user.role].toLowerCase()}.` })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setBusyUserId(null)
    }
  }

  const handleRemove = async (staffMember) => {
    const isConfirmed = window.confirm(
      `Remove ${staffMember.name} from the team? They lose access right away and their conversations become unassigned.`,
    )
    if (!isConfirmed) {
      return
    }
    setBusyUserId(staffMember.id)
    try {
      await removeStaffMember({ userId: staffMember.id })
      setStaffMembers((currentMembers) => currentMembers.filter((member) => member.id !== staffMember.id))
      showToast({ tone: 'success', message: `${staffMember.name} was removed from the team.` })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setBusyUserId(null)
    }
  }

  let content
  if (isLoading) {
    content = (
      <div className={styles.centered}>
        <Spinner size={24} label="Loading the team" />
      </div>
    )
  } else if (loadError) {
    content = (
      <EmptyState
        icon={<Users size={24} />}
        title="Could not load the team"
        description={loadError}
        action={<Button variant="secondary" onClick={retryLoad}>Try again</Button>}
      />
    )
  } else {
    content = (
      <ul className={styles.staffList}>
        {staffMembers.map((staffMember) => (
          <StaffMemberRow
            key={staffMember.id}
            staffMember={staffMember}
            isCurrentUser={staffMember.id === currentUserId}
            isBusy={busyUserId === staffMember.id}
            onChangeRole={handleChangeRole}
            onRemove={handleRemove}
          />
        ))}
      </ul>
    )
  }

  return (
    <Card title="Team members" subtitle="People who can sign in to this workspace. Invitees appear here once they accept.">
      {content}
    </Card>
  )
}
