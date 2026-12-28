import { useState } from 'react'
import { UserPlus, Users } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useTeamMembers } from '../hooks/useTeamMembers.js'
import { useTeams } from '../hooks/useTeams.js'
import { useStaffNotifications } from '../hooks/useStaffNotifications.jsx'
import { useToast } from '../hooks/useToast.jsx'
import { ROLE_LABELS, isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { InviteTeammateDialog } from '../components/team/InviteTeammateDialog'
import { PendingInvitations } from '../components/team/PendingInvitations'
import { RoutingCard } from '../components/team/RoutingCard'
import { TeamsCard } from '../components/team/TeamsCard'
import { TransferOwnershipDialog } from '../components/team/TransferOwnershipDialog'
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
  { value: 'admin', label: t('Admin') },
  { value: 'agent', label: t('Agent') },
]

// Team: the staff of this business. Owners and admins invite people, see and cancel pending invitations, change
// admin/agent roles and remove people. The owner can make an admin with a confirmed email the owner (#207).
// Teams inside the workspace and automatic assignment come below the people (#230).
// The owner and your own row have no role or remove controls (the server refuses both anyway).
export function TeamPage() {
  useDocumentTitle(t('Team'))
  const { currentUser, setCurrentUserRole } = useCurrentUser()
  const { onlineUserIds } = useStaffNotifications()
  const { showToast } = useToast()
  const { members, isLoading, errorMessage, changeRole, removeMember, reloadMembers } = useTeamMembers()
  const teamList = useTeams()
  const [inviteDialogKey, setInviteDialogKey] = useState(0)
  const [isInviteOpen, setIsInviteOpen] = useState(false)
  const [memberToRemove, setMemberToRemove] = useState(null)
  const [isRemoving, setIsRemoving] = useState(false)
  const [invitationsReloadKey, setInvitationsReloadKey] = useState(0)
  const [newOwnerCandidate, setNewOwnerCandidate] = useState(null)
  const [transferDialogKey, setTransferDialogKey] = useState(0)
  const canManage = isStaffManager(currentUser)
  const isOwner = currentUser?.role === 'owner'

  const closeInvite = () => {
    setIsInviteOpen(false)
    setInvitationsReloadKey((key) => key + 1)
  }

  const openTransfer = (member) => {
    setTransferDialogKey((key) => key + 1)
    setNewOwnerCandidate(member)
  }

  const finishTransfer = ({ newOwner }) => {
    setNewOwnerCandidate(null)
    setCurrentUserRole('admin')
    showToast({ tone: 'success', message: t('{{name}} is now the owner. You are an admin.', { name: newOwner.name }) })
    reloadMembers()
  }

  const openInvite = () => {
    setInviteDialogKey((key) => key + 1)
    setIsInviteOpen(true)
  }

  const saveRole = async (member, role) => {
    try {
      await changeRole(member.id, role)
      showToast({ tone: 'success', message: t('{{name}} is now {{value}}.', { name: member.name, value: ROLE_LABELS[role] }) })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    }
  }

  const confirmRemove = async () => {
    setIsRemoving(true)
    try {
      await removeMember(memberToRemove.id)
      showToast({ tone: 'success', message: t('{{name}} was removed.', { name: memberToRemove.name }) })
      setMemberToRemove(null)
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsRemoving(false)
    }
  }

  const hasControls = (member) => canManage && member.role !== 'owner' && member.id !== currentUser?.id

  /** @type {any[]} */
  const columns = [
    {
      key: 'name',
      header: t('Name'),
      render: (member) => (
        <div className={styles.person}>
          <Avatar name={member.name} size="small" isOnline={onlineUserIds.has(member.id)} />
          <span className={styles.primaryText}>
            {member.name}
            {member.id === currentUser?.id && <span className={styles.youTag}>{t('You')}</span>}
            {onlineUserIds.has(member.id) && <span className="visuallyHidden"> {' '}{t('online')}</span>}
          </span>
        </div>
      ),
    },
    { key: 'email', header: t('Email'), render: (member) => <span className={styles.secondaryText}>{member.email}</span> },
    {
      key: 'role',
      header: t('Role'),
      width: 170,
      stopsRowClick: true,
      render: (member) =>
        hasControls(member) ? (
          <Select
            label={t('Role of {{name}}', { name: member.name })}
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
  // Only an admin with a confirmed email can take over: an unconfirmed owner would turn the chat widget off.
  const renderMakeOwner = (member) => {
    if (!isOwner || member.role !== 'admin') {
      return null
    }
    if (!member.isEmailVerified) {
      return <span className={styles.secondaryText}>{t('Email not confirmed')}</span>
    }
    return (
      <Button variant="ghost" size="small" onClick={() => openTransfer(member)}>
        {t('Make owner')}
      </Button>
    )
  }

  if (canManage) {
    columns.push({
      key: 'actions',
      header: <span className="visuallyHidden">{t('Actions')}</span>,
      width: isOwner ? 260 : 110,
      align: 'end',
      render: (member) =>
        hasControls(member) ? (
          <div className={styles.actions}>
            {renderMakeOwner(member)}
            <Button variant="ghost" size="small" onClick={() => setMemberToRemove(member)}>
              {t('Remove')}
            </Button>
          </div>
        ) : null,
    })
  }

  return (
    <StaffPage
      title={t('Team')}
      subtitle={canManage ? t('The people who answer your customers.') : t('The people who answer your customers. Only owners and admins can change the team.')}
      navbarActions={
        canManage ? (
          <Button leadingIcon={<UserPlus size={16} aria-hidden="true" />} onClick={openInvite}>
            {t('Invite teammate')}
          </Button>
        ) : null
      }
    >
      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={3} columnCount={3} label={t('Loading team')} />}
        {!isLoading && errorMessage && (
          <EmptyState icon={<Users size={24} />} title={t('The team could not be loaded')} description={errorMessage} />
        )}
        {!isLoading && !errorMessage && (
          <DataTable caption={t('Team members')} columns={columns} rows={members} getRowId={(member) => member.id} />
        )}
      </Card>

      {canManage && <PendingInvitations reloadKey={invitationsReloadKey} />}

      <TeamsCard teamList={teamList} members={members} canManage={canManage} />
      {canManage && !teamList.isLoading && !teamList.errorMessage && <RoutingCard teams={teamList.teams} />}

      <InviteTeammateDialog key={`invite-${inviteDialogKey}`} isOpen={isInviteOpen} onClose={closeInvite} />
      <TransferOwnershipDialog
        key={`transfer-${transferDialogKey}`}
        newOwner={newOwnerCandidate}
        onClose={() => setNewOwnerCandidate(null)}
        onTransferred={finishTransfer}
      />
      <ConfirmDialog
        isOpen={Boolean(memberToRemove)}
        title={t('Remove {{name}}?', { name: memberToRemove?.name ?? '' })}
        description={t('They lose access straight away. Conversations assigned to them become unassigned.')}
        confirmLabel={t('Remove')}
        onConfirm={confirmRemove}
        onCancel={() => setMemberToRemove(null)}
        isWorking={isRemoving}
      />
    </StaffPage>
  )
}
