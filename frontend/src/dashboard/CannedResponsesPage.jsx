import { useState } from 'react'
import { MessageSquareText, Plus } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { createCannedResponse, deleteCannedResponse, updateCannedResponse } from '../api/cannedResponsesApi.js'
import { useCannedResponses } from '../hooks/useCannedResponses.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useToast } from '../hooks/useToast.jsx'
import { formatEuropeanDate } from '../utils/dateFormatting.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { CannedResponseFormDrawer } from '../components/cannedResponses/CannedResponseFormDrawer'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonRows } from '../components/ui/Skeleton'
import styles from './DashboardTablePage.module.css'

const COLUMNS = [
  { key: 'shortcut', header: t('Shortcut'), render: (item) => <span className={styles.primaryText}>/{item.shortcutText}</span> },
  {
    key: 'body',
    header: t('Text'),
    render: (item) => (
      <div className={styles.titleCell}>
        <span className={styles.secondaryText}>{item.body}</span>
      </div>
    ),
  },
  { key: 'updated', header: t('Updated'), width: 130, render: (item) => formatEuropeanDate(item.updatedAt) },
]

// Saved replies for the inbox (#222). Owners and admins write them; agents see which shortcuts exist.
export function CannedResponsesPage() {
  useDocumentTitle(t('Canned responses'))
  const { currentUser } = useCurrentUser()
  const { showToast } = useToast()
  const { cannedResponses, isLoading, errorMessage, reload } = useCannedResponses()
  const [drawerState, setDrawerState] = useState({ isOpen: false, key: 0, cannedResponse: null })
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)
  const canManage = isStaffManager(currentUser)

  const openDrawer = (cannedResponse) => setDrawerState((current) => ({ isOpen: true, key: current.key + 1, cannedResponse }))
  const closeDrawer = () => setDrawerState((current) => ({ ...current, isOpen: false }))

  const saveCannedResponse = async (fields) => {
    try {
      if (drawerState.cannedResponse) {
        await updateCannedResponse(drawerState.cannedResponse.id, fields)
      } else {
        await createCannedResponse(fields)
      }
      showToast({ tone: 'success', message: t('Canned response saved.') })
      closeDrawer()
      reload()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    }
  }

  const confirmDelete = async () => {
    setIsDeleting(true)
    try {
      await deleteCannedResponse(drawerState.cannedResponse.id)
      showToast({ tone: 'success', message: t('Canned response deleted.') })
      setIsDeleteConfirmOpen(false)
      closeDrawer()
      reload()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsDeleting(false)
    }
  }

  const isEmpty = !isLoading && !errorMessage && cannedResponses.length === 0
  const writeButton = canManage ? (
    <Button leadingIcon={<Plus size={16} aria-hidden="true" />} onClick={() => openDrawer(null)}>
      {isEmpty ? t('Write your first response') : t('New response')}
    </Button>
  ) : null

  return (
    <StaffPage
      title={t('Canned responses')}
      subtitle={
        canManage
          ? t('Replies your team inserts in the inbox by typing / and the shortcut.')
          : t('Type / and the shortcut in the inbox to insert one. Only owners and admins can change them.')
      }
      navbarActions={writeButton}
    >
      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={4} columnCount={3} label={t('Loading canned responses')} />}
        {!isLoading && errorMessage && (
          <EmptyState icon={<MessageSquareText size={24} />} title={t('The canned responses could not be loaded')} description={errorMessage} />
        )}
        {isEmpty && (
          <EmptyState
            icon={<MessageSquareText size={24} />}
            title={t('No canned responses yet')}
            description={t('Save the answers your team writes again and again, for example your return policy.')}
            action={writeButton}
          />
        )}
        {cannedResponses.length > 0 && (
          <DataTable
            caption={t('Canned responses')}
            columns={COLUMNS}
            rows={cannedResponses}
            getRowId={(item) => item.id}
            onRowClick={canManage ? openDrawer : null}
          />
        )}
      </Card>

      <CannedResponseFormDrawer
        key={drawerState.key}
        cannedResponse={drawerState.cannedResponse}
        isOpen={drawerState.isOpen}
        onClose={closeDrawer}
        onSave={saveCannedResponse}
        onDelete={() => setIsDeleteConfirmOpen(true)}
      />
      <ConfirmDialog
        isOpen={isDeleteConfirmOpen}
        title={t('Delete this canned response?')}
        description={t('Your team can no longer insert it. Replies already sent do not change.')}
        confirmLabel={t('Delete response')}
        onConfirm={confirmDelete}
        onCancel={() => setIsDeleteConfirmOpen(false)}
        isWorking={isDeleting}
      />
    </StaffPage>
  )
}
