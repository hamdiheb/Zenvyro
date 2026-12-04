import { ShieldAlert } from 'lucide-react'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { AppShell } from '../components/layout/AppShell'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { InviteStaffCard } from './InviteStaffCard.jsx'
import { StaffListCard } from './StaffListCard.jsx'
import { canManageStaff } from './staffRoles.js'
import styles from './TeamPage.module.css'

// Owners and admins invite teammates and manage roles. The API enforces the same rule (403 for agents);
// hiding the page only keeps agents from seeing controls that would fail.
export function TeamPage() {
  const { currentUser } = useCurrentUser()

  return (
    <AppShell title="Team" subtitle="Invite teammates and decide what they can do.">
      {canManageStaff(currentUser) ? (
        <div className={styles.teamLayout}>
          <InviteStaffCard />
          <StaffListCard currentUserId={currentUser.id} />
        </div>
      ) : (
        <Card>
          <EmptyState
            icon={<ShieldAlert size={24} />}
            title="Only owners and admins can manage the team"
            description="Ask an admin of your workspace if you need to invite someone or change a role."
          />
        </Card>
      )}
    </AppShell>
  )
}
