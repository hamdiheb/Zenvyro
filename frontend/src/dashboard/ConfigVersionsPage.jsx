import { useState } from 'react'
import { History } from 'lucide-react'
import { CONFIG_VERSION_LIST_LIMIT, restoreConfigVersion } from '../api/businessConfigVersionsApi.js'
import { useConfigVersions } from '../hooks/useConfigVersions.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useStaffMembers } from '../hooks/useStaffMembers.js'
import { useToast } from '../hooks/useToast.jsx'
import { formatEuropeanDateTime } from '../utils/dateFormatting.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { ConfigVersionDrawer } from '../components/settings/ConfigVersionDrawer'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonRows } from '../components/ui/Skeleton'
import styles from './ConfigVersionsPage.module.css'
import tableStyles from './DashboardTablePage.module.css'

// Every save of the rules or the AI settings creates a version. Staff can read the history; selecting a row shows
// that version's settings and rules, or what changed between it and another one. Owners and admins can restore an old
// version (#234), which saves it again as a new one.
export function ConfigVersionsPage() {
  useDocumentTitle('Configuration history')
  const { versions, isLoading, errorMessage, reloadVersions } = useConfigVersions()
  const { nameFor } = useStaffMembers()
  const [selectedVersion, setSelectedVersion] = useState(null)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [isRestoreConfirmOpen, setIsRestoreConfirmOpen] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()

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

  const confirmRestore = async () => {
    setIsRestoring(true)
    try {
      const { configVersion } = await restoreConfigVersion(selectedVersion.id)
      showToast({
        tone: 'success',
        message: `Version ${selectedVersion.versionNumber} restored. Saved as configuration version ${configVersion.versionNumber}.`,
      })
      setIsDrawerOpen(false)
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsRestoring(false)
      setIsRestoreConfirmOpen(false)
      reloadVersions()
    }
  }

  return (
    <StaffPage title="Configuration history" subtitle="Every change to your rules and AI settings. Select a version to see or compare what was saved.">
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
        key={selectedVersion?.id}
        version={selectedVersion}
        versions={versions}
        savedByName={selectedVersion ? describeSavedBy(selectedVersion) : ''}
        isOpen={isDrawerOpen}
        onClose={() => setIsDrawerOpen(false)}
        onRestore={isStaffManager(currentUser) && selectedVersion && !selectedVersion.isActive ? () => setIsRestoreConfirmOpen(true) : null}
      />
      <ConfirmDialog
        isOpen={isRestoreConfirmOpen}
        title={`Restore version ${selectedVersion?.versionNumber ?? ''}?`}
        description="Your rules and AI settings go back to how they were in this version, and the AI uses them right away. It is saved as a new version, so you can always return to the current one. Knowledge articles do not change."
        confirmLabel="Restore version"
        onConfirm={confirmRestore}
        onCancel={() => setIsRestoreConfirmOpen(false)}
        isWorking={isRestoring}
      />
    </StaffPage>
  )
}
