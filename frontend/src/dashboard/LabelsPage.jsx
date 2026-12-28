import { useState } from 'react'
import { Plus, Tag } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { createLabel, deleteLabel, updateLabel } from '../api/labelsApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useLabels } from '../hooks/useLabels.js'
import { useToast } from '../hooks/useToast.jsx'
import { pickNextLabelColor } from '../utils/labelColors.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { LabelFormDrawer } from '../components/labels/LabelFormDrawer'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { LabelChip } from '../components/ui/LabelChip'
import { SkeletonRows } from '../components/ui/Skeleton'

const COLUMNS = [{ key: 'name', header: t('Label'), render: (label) => <LabelChip name={label.name} colorHex={label.colorHex} /> }]

// The labels of the workspace (#229). Everyone can add one, here or in the inbox. A change or a delete touches every
// conversation that has the label, so only owners and admins do that.
export function LabelsPage() {
  useDocumentTitle(t('Labels'))
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()
  const { labels, isLoading, errorMessage, reload } = useLabels()
  const [drawerState, setDrawerState] = useState({ isOpen: false, key: 0, label: null })
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const canManage = isStaffManager(currentUser)

  const openDrawer = (label) => setDrawerState((current) => ({ isOpen: true, key: current.key + 1, label }))
  const closeDrawer = () => setDrawerState((current) => ({ ...current, isOpen: false }))

  const saveLabel = async (fields) => {
    try {
      if (drawerState.label) {
        await updateLabel(drawerState.label.id, fields)
      } else {
        await createLabel(fields)
      }
      showToast({ tone: 'success', message: t('Label saved.') })
      closeDrawer()
      reload()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    }
  }

  const confirmDelete = async () => {
    setIsDeleting(true)
    try {
      await deleteLabel(drawerState.label.id)
      showToast({ tone: 'success', message: t('Label deleted.') })
      setIsDeleteConfirmOpen(false)
      closeDrawer()
      reload()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsDeleting(false)
    }
  }

  const isEmpty = !isLoading && !errorMessage && labels.length === 0
  const newButton = (
    <Button leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => openDrawer(null)}>
      {isEmpty ? t('Add your first label') : t('New label')}
    </Button>
  )

  return (
    <StaffPage
      title={t('Labels')}
      subtitle={
        canManage
          ? t('Sort conversations by topic. Your team adds labels in the inbox.')
          : t('Sort conversations by topic. Only owners and admins can change or delete a label.')
      }
      navbarActions={newButton}
    >
      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={4} columnCount={1} label={t('Loading labels')} />}
        {!isLoading && errorMessage && <EmptyState icon={<Tag size={24} />} title={t('The labels could not be loaded')} description={errorMessage} />}
        {isEmpty && (
          <EmptyState
            icon={<Tag size={24} />}
            title={t('No labels yet')}
            description={t('Labels group conversations, for example Refund or Delivery, so your team can filter the inbox.')}
            action={newButton}
          />
        )}
        {labels.length > 0 && (
          <DataTable caption={t('Labels')} columns={COLUMNS} rows={labels} getRowId={(label) => label.id} onRowClick={canManage ? openDrawer : null} />
        )}
      </Card>

      <LabelFormDrawer
        key={drawerState.key}
        label={drawerState.label}
        defaultColorHex={pickNextLabelColor(labels.length)}
        isOpen={drawerState.isOpen}
        onClose={closeDrawer}
        onSave={saveLabel}
        onDelete={() => setIsDeleteConfirmOpen(true)}
      />
      <ConfirmDialog
        isOpen={isDeleteConfirmOpen}
        title={t('Delete the label "{{value}}"?', { value: drawerState.label?.name ?? '' })}
        description={t('It is removed from every conversation that has it. The conversations stay. This cannot be undone.')}
        confirmLabel={t('Delete label')}
        onConfirm={confirmDelete}
        onCancel={() => setIsDeleteConfirmOpen(false)}
        isWorking={isDeleting}
      />
    </StaffPage>
  )
}
