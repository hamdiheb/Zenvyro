import { useState } from 'react'
import { History } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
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
  useDocumentTitle(t('Configuration history'))
  const { versions, isLoading, errorMessage, reloadVersions } = useConfigVersions()
  const { nameFor } = useStaffMembers()
  const [selectedVersion, setSelectedVersion] = useState(null)
  const [isDrawerOpen, setIsDrawerOpen] = useState(false)
  const [isRestoreConfirmOpen, setIsRestoreConfirmOpen] = useState(false)
  const [isRestoring, setIsRestoring] = useState(false)
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()

  const describeSavedBy = (version) => nameFor(version.createdByUserId) || (version.createdByUserId ? t('A former teammate') : t('Zenvyro'))

  const columns = [
    { key: 'version', header: t('Version'), width: 120, render: (version) => <span className={tableStyles.primaryText}>{t('Version {{versionNumber}}', { versionNumber: version.versionNumber })}</span> },
    { key: 'savedBy', header: t('Saved by'), render: describeSavedBy },
    { key: 'date', header: t('Date and time'), width: 180, render: (version) => formatEuropeanDateTime(version.createdAt) },
    {
      key: 'active',
      header: t('Status'),
      width: 110,
      render: (version) => (version.isActive ? <span className={styles.activePill}>{t('Active')}</span> : null),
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
        message: t('Version {{versionNumber}} restored. Saved as configuration version {{versionNumber2}}.', { versionNumber: selectedVersion.versionNumber, versionNumber2: configVersion.versionNumber }),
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
    <StaffPage title={t('Configuration history')} subtitle={t('Every change to your rules and AI settings. Select a version to see or compare what was saved.')}>
      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={5} columnCount={4} label={t('Loading versions')} />}
        {!isLoading && errorMessage && (
          <EmptyState
            icon={<History size={24} />}
            title={t('The history could not be loaded')}
            description={errorMessage}
            action={<Button variant="secondary" onClick={reloadVersions}>{t('Try again')}</Button>}
          />
        )}
        {!isLoading && !errorMessage && versions.length === 0 && (
          <EmptyState icon={<History size={24} />} title={t('No versions yet')} description={t('The first version is created when your workspace is set up.')} />
        )}
        {!isLoading && !errorMessage && versions.length > 0 && (
          <>
            <DataTable caption={t('Configuration versions')} columns={columns} rows={versions} getRowId={(version) => version.id} onRowClick={openVersion} />
            {versions.length >= CONFIG_VERSION_LIST_LIMIT && (
              <p className={tableStyles.footnote}>{t('Showing the latest {{limit}} versions.', { limit: CONFIG_VERSION_LIST_LIMIT })}</p>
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
        title={t('Restore version {{value}}?', { value: selectedVersion?.versionNumber ?? '' })}
        description={t('Your rules and AI settings go back to how they were in this version, and the AI uses them right away. It is saved as a new version, so you can always return to the current one. Knowledge articles do not change.')}
        confirmLabel={t('Restore version')}
        onConfirm={confirmRestore}
        onCancel={() => setIsRestoreConfirmOpen(false)}
        isWorking={isRestoring}
      />
    </StaffPage>
  )
}
