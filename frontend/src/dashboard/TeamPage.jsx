import { useState } from 'react'
import { UserPlus, Users } from 'lucide-react'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useTeamMembers } from '../hooks/useTeamMembers.js'
import { useToast } from '../hooks/useToast.jsx'
import { ROLE_LABELS, isStaffManager } from '../utils/staffRoles.js'
import { AppShell } from '../components/layout/AppShell'
import { PageHeader } from '../components/layout/PageHeader'
import { InviteTeammateDialog } from '../components/team/InviteTeammateDialog'
import { Avatar } from '../components/ui/Avatar'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'
import { SkeletonRows } from '../components/ui/Skeleton'
import styles from './TeamPage.module.css'

const EDITABLE_ROLE_OPTIONS = [
  { value: 'admin', label: 'Admin' },
  { value: 'agent', label: 'Agent' },
]

// Team: the staff of this business. Owners and admins invite people, change admin/agent roles and remove
// people. The owner and your own row have no controls (the server refuses both anyway).
export function TeamPage() {
  useDocumentTitle('Team')
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()
  const { members, isLoading, errorMessage, changeRole, removeMember } = useTeamMembers()
  const [inviteDialogKey, setInviteDialogKey] = useState(0)
  const [isInviteOpen, setIsInviteOpen] = useState(false)
  const [memberToRemove, setMemberToRemove] = useState(null)
  const [isRemoving, setIsRemoving] = useState(false)
  const canManage = isStaffManager(currentUser)

  const openInvite = () => {
    setInviteDialogKey((key) => key + 1)
    setIsInviteOpen(true)
  }

  const saveRole = async (member, role) => {
    try {
      await changeRole(member.id, role)
      showToast({ tone: 'success', message: `${member.name} is now ${ROLE_LABELS[role]}.` })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    }
  }

  const confirmRemove = async () => {
    setIsRemoving(true)
    try {
      await removeMember(memberToRemove.id)
      showToast({ tone: 'success', message: `${memberToRemove.name} was removed.` })
      setMemberToRemove(null)
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsRemoving(false)
    }
  }

  const hasControls = (member) => canManage && member.role !== 'owner' && member.id !== currentUser?.id

  const columns = [
    {
      key: 'name',
      header: 'Name',
      render: (member) => (
        <div className={styles.person}>
          <Avatar name={member.name} size="small" />
          <span className={styles.primaryText}>
            {member.name}
            {member.id === currentUser?.id && <span className={styles.youTag}>You</span>}
          </span>
        </div>
      ),
    },
    { key: 'email', header: 'Email', render: (member) => <span className={styles.secondaryText}>{member.email}</span> },
    {
      key: 'role',
      header: 'Role',
      width: 170,
      stopsRowClick: true,
      render: (member) =>
        hasControls(member) ? (
          <Select
            label={`Role of ${member.name}`}
            size="small"
            options={EDITABLE_ROLE_OPTIONS}
            value={member.role}
            onChange={(role) => saveRole(member, role)}
          />
        ) : (
          <span>{ROLE_LABELS[member.role] || member.role}</span>
        ),
    },
  ]
  if (canManage) {
    columns.push({
      key: 'actions',
      header: <span className="visuallyHidden">Actions</span>,
      width: 110,
      align: 'end',
      render: (member) =>
        hasControls(member) ? (
          <Button variant="ghost" size="small" onClick={() => setMemberToRemove(member)}>
            Remove
          </Button>
        ) : null,
    })
  }

  return (
    <AppShell title="Team" subtitle="The people who answer your customers.">
      <PageHeader
        title="Team members"
        description={canManage ? 'Invite people and choose what they can do.' : 'Only owners and admins can change the team.'}
        actions={
          canManage ? (
            <Button leadingIcon={<UserPlus size={16} aria-hidden="true" />} onClick={openInvite}>
              Invite teammate
            </Button>
          ) : null
        }
      />
      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={3} columnCount={3} label="Loading team" />}
        {!isLoading && errorMessage && (
          <EmptyState icon={<Users size={24} />} title="The team could not be loaded" description={errorMessage} />
        )}
        {!isLoading && !errorMessage && (
          <DataTable caption="Team members" columns={columns} rows={members} getRowId={(member) => member.id} />
        )}
      </Card>

      <InviteTeammateDialog key={inviteDialogKey} isOpen={isInviteOpen} onClose={() => setIsInviteOpen(false)} />
      <ConfirmDialog
        isOpen={Boolean(memberToRemove)}
        title={`Remove ${memberToRemove?.name || 'this person'}?`}
        description="They lose access straight away. Conversations assigned to them become unassigned."
        confirmLabel="Remove"
        onConfirm={confirmRemove}
        onCancel={() => setMemberToRemove(null)}
        isWorking={isRemoving}
      />
    </AppShell>
  )
}
