import { useState } from 'react'
import { History } from 'lucide-react'
import { CONFIG_VERSION_LIST_LIMIT } from '../api/businessConfigVersionsApi.js'
import { useConfigVersions } from '../hooks/useConfigVersions.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useStaffMembers } from '../hooks/useStaffMembers.js'
import { formatEuropeanDateTime } from '../utils/dateFormatting.js'
import { AppShell } from '../components/layout/AppShell'
import { PageHeader } from '../components/layout/PageHeader'
import { ConfigVersionDrawer } from '../components/settings/ConfigVersionDrawer'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonRows } from '../components/ui/Skeleton'
import styles from './ConfigVersionsPage.module.css'
import tableStyles from './DashboardTablePage.module.css'

// Every save of the rules or the AI settings creates a version. Staff can read the history; selecting a row shows
// that version's settings and rules read only. Comparing two versions is a later improvement.
export function ConfigVersionsPage() {
  useDocumentTitle('Configuration history')
  const { versions, isLoading, errorMessage, reloadVersions } = useConfigVersions()
  const { nameFor } = useStaffMembers()
  const [selectedVersion, setSelectedVersion] = useState(null)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)

  const describeSavedBy = (version) => nameFor(version.createdByUserId) || (version.createdByUserId ? 'A former teammate' : 'Zenvyro')

  const columns = [
    { key: 'version', header: 'Version', width: 120, render: (version) => <span className={tableStyles.primaryText}>Version {version.versionNumber}</span> },
    { key: 'savedBy', header: 'Saved by', render: describeSavedBy },
    { key: 'date', header: 'Date and time', width: 180, render: (version) => formatEuropeanDateTime(version.createdAt) },
    {
      key: 'active',
      header: 'Status',
      width: 110,
      render: (version) => (version.isActive ? <span className={styles.activePill}>Active</span> : null),
    },
  ]

  const openVersion = (version) => {
    setSelectedVersion(version)
    setIsDrawerOpen(true)
  }

  return (
    <AppShell title="Configuration history" subtitle="Every change to your rules and AI settings is saved as a version.">
      <PageHeader title="Versions" description="Newest first. Select a version to see exactly what was saved." />
      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={5} columnCount={4} label="Loading versions" />}
        {!isLoading && errorMessage && (
          <EmptyState
            icon={<History size={24} />}
            title="The history could not be loaded"
            description={errorMessage}
            action={<Button variant="secondary" onClick={reloadVersions}>Try again</Button>}
          />
        )}
        {!isLoading && !errorMessage && versions.length === 0 && (
          <EmptyState icon={<History size={24} />} title="No versions yet" description="The first version is created when your workspace is set up." />
        )}
        {!isLoading && !errorMessage && versions.length > 0 && (
          <>
            <DataTable caption="Configuration versions" columns={columns} rows={versions} getRowId={(version) => version.id} onRowClick={openVersion} />
            {versions.length >= CONFIG_VERSION_LIST_LIMIT && (
              <p className={tableStyles.footnote}>Showing the latest {CONFIG_VERSION_LIST_LIMIT} versions.</p>
            )}
          </>
        )}
      </Card>
      <ConfigVersionDrawer
        version={selectedVersion}
        savedByName={selectedVersion ? describeSavedBy(selectedVersion) : ''}
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
      />
    </AppShell>
  )
}
