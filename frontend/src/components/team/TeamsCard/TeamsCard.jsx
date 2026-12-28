import { useState } from 'react'
import { Plus } from 'lucide-react'
import { createTeam, deleteTeam, updateTeam } from '../../../api/teamsApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { DataTable } from '../../ui/DataTable'
import { TeamFormDrawer } from '../TeamFormDrawer'
import styles from './TeamsCard.module.css'

function describeMembers(team, members) {
  const names = members.filter(({ id }) => team.memberIds.includes(id)).map(({ name }) => name)
  return names.length > 0 ? names.join(', ') : 'Nobody yet'
}

// The teams inside the workspace, such as Billing or Delivery (#230). Everyone sees them, owners and admins change them.
// teamList is the answer of useTeams.
export function TeamsCard({ teamList, members, canManage }) {
  const { teams, isLoading, errorMessage, reload } = teamList
  const { showToast } = useToast()
  const [drawerState, setDrawerState] = useState({ isOpen: false, key: 0, team: null })
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  const openDrawer = (team) => setDrawerState((current) => ({ isOpen: true, key: current.key + 1, team }))
  const closeDrawer = () => setDrawerState((current) => ({ ...current, isOpen: false }))

  const saveTeam = async (fields) => {
    try {
      if (drawerState.team) {
        await updateTeam(drawerState.team.id, fields)
      } else {
        await createTeam(fields)
      }
      showToast({ tone: 'success', message: 'Team saved.' })
      closeDrawer()
      reload()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    }
  }

  const confirmDelete = async () => {
    setIsDeleting(true)
    try {
      await deleteTeam(drawerState.team.id)
      showToast({ tone: 'success', message: 'Team deleted.' })
      setIsDeleteConfirmOpen(false)
      closeDrawer()
      reload()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsDeleting(false)
    }
  }

  if (isLoading || (!canManage && !errorMessage && teams.length === 0)) {
    return null
  }

  const columns = [
    { key: 'name', header: 'Team', render: (team) => <span className={styles.name}>{team.name}</span> },
    { key: 'members', header: 'People', render: (team) => <span className={styles.people}>{describeMembers(team, members)}</span> },
  ]

  return (
    <Card
      title="Teams"
      className={styles.card}
      actions={
        canManage && !errorMessage ? (
          <Button variant="secondary" size="small" leadingIcon={<Plus size={14} aria-hidden="true" />} onClick={() => openDrawer(null)}>
            New team
          </Button>
        ) : null
      }
    >
      {errorMessage && <p className={styles.note}>The teams could not be loaded. {errorMessage}</p>}
      {!errorMessage && teams.length === 0 && (
        <p className={styles.note}>No teams yet. A team, for example Billing or Delivery, lets you sort the inbox by who should answer.</p>
      )}
      {teams.length > 0 && (
        <DataTable caption="Teams" columns={columns} rows={teams} getRowId={(team) => team.id} onRowClick={canManage ? openDrawer : null} />
      )}

      <TeamFormDrawer
        key={drawerState.key}
        team={drawerState.team}
        members={members}
        isOpen={drawerState.isOpen}
        onClose={closeDrawer}
        onSave={saveTeam}
        onDelete={() => setIsDeleteConfirmOpen(true)}
      />
      <ConfirmDialog
        isOpen={isDeleteConfirmOpen}
        title={`Delete the team "${drawerState.team?.name ?? ''}"?`}
        description="Its conversations stay, without a team. The people stay in the workspace. This cannot be undone."
        confirmLabel="Delete team"
        onConfirm={confirmDelete}
        onCancel={() => setIsDeleteConfirmOpen(false)}
        isWorking={isDeleting}
      />
    </Card>
  )
}
