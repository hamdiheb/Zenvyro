import { useState } from 'react'
import { Link } from 'react-router-dom'
import { HandCoins } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { useActionRequests } from '../hooks/useActionRequests.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { ActionRequestItem } from '../components/requests/ActionRequestItem'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonRows } from '../components/ui/Skeleton'
import { Tabs } from '../components/ui/Tabs'
import styles from './RequestsPage.module.css'

const TABS = [
  { value: 'pending', label: t('To decide') },
  { value: 'approved', label: t('To do') },
  { value: 'completed', label: t('Done') },
  { value: 'rejected', label: t('Rejected') },
]
const EMPTY_TITLES = {
  pending: t('Nothing to decide'),
  approved: t('Nothing to do'),
  completed: t('Nothing done yet'),
  rejected: t('Nothing rejected'),
}

function RequestList({ status, canDecide }) {
  const { actionRequests, isLoading, errorMessage, hasMore, isLoadingMore, loadMore, storeActionRequest } = useActionRequests({ status })
  if (isLoading) {
    return <SkeletonRows rowCount={3} columnCount={2} label={t('Loading requests')} />
  }
  if (errorMessage && actionRequests.length === 0) {
    return <EmptyState icon={<HandCoins size={24} />} title={t('The requests could not be loaded')} description={errorMessage} />
  }
  if (actionRequests.length === 0) {
    return (
      <EmptyState
        icon={<HandCoins size={24} />}
        title={EMPTY_TITLES[status]}
        description={t('When a customer wants a refund or a cancellation, the AI or a teammate asks for it here.')}
      />
    )
  }
  return (
    <ul className={styles.list}>
      {actionRequests.map((actionRequest) => (
        <li key={actionRequest.id}>
          <ActionRequestItem
            actionRequest={actionRequest}
            canDecide={canDecide}
            onChanged={storeActionRequest}
            link={
              <Link to={`/agent/conversations/${actionRequest.conversationId}`} className={styles.link}>
                {t('Open the conversation with {{customerName}}', { customerName: actionRequest.customerName || t('Website visitor') })}
              </Link>
            }
          />
        </li>
      ))}
      {hasMore && (
        <li>
          <Button variant="ghost" size="small" onClick={loadMore} isLoading={isLoadingMore}>
            {t('Load more requests')}
          </Button>
        </li>
      )}
    </ul>
  )
}

// Every action request of the workspace (#236), by state.
export function RequestsPage() {
  useDocumentTitle(t('Requests'))
  const { currentUser } = useCurrentUser()
  const [status, setStatus] = useState('pending')

  return (
    <StaffPage title={t('Requests')} subtitle={t('Refunds, cancellations and other things a person must approve. Zenvyro never carries them out itself.')}>
      <Tabs tabs={TABS} activeValue={status} onChange={setStatus} label={t('Requests by state')} className={styles.tabs} />
      <Card padding="none">
        <RequestList key={status} status={status} canDecide={isStaffManager(currentUser)} />
      </Card>
    </StaffPage>
  )
}
