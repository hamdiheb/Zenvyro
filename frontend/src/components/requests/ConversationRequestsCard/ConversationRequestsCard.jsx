import { useState } from 'react'
import { Plus } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useActionRequests } from '../../../hooks/useActionRequests.js'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { ActionRequestItem } from '../ActionRequestItem'
import { NewActionRequestDialog } from '../NewActionRequestDialog'
import styles from './ConversationRequestsCard.module.css'

// The action requests of the open conversation (#236). Mount it again (key) for another conversation.
/** @param {{ conversationId: string, canDecide: boolean }} props */
export function ConversationRequestsCard({ conversationId, canDecide }) {
  const { actionRequests, isLoading, errorMessage, hasMore, isLoadingMore, loadMore, storeActionRequest } = useActionRequests({ conversationId })
  const [dialogState, setDialogState] = useState({ isOpen: false, key: 0 })

  return (
    <Card title={t('Requests')} padding="small">
      <div className={styles.content}>
        {errorMessage && <p className={styles.note}>{errorMessage}</p>}
        {!isLoading && !errorMessage && actionRequests.length === 0 && (
          <p className={styles.note}>{t('Ask an owner or admin to approve a refund, a cancellation or something else.')}</p>
        )}
        {actionRequests.map((actionRequest) => (
          <ActionRequestItem key={actionRequest.id} actionRequest={actionRequest} canDecide={canDecide} onChanged={storeActionRequest} />
        ))}
        {hasMore && (
          <Button variant="ghost" size="small" onClick={loadMore} isLoading={isLoadingMore}>
            {t('Load more')}
          </Button>
        )}
        <Button
          variant="secondary"
          size="small"
          leadingIcon={<Plus size={14} aria-hidden="true" />}
          onClick={() => setDialogState(({ key }) => ({ isOpen: true, key: key + 1 }))}
        >
          {t('New request')}
        </Button>
      </div>
      <NewActionRequestDialog
        key={dialogState.key}
        conversationId={conversationId}
        isOpen={dialogState.isOpen}
        onClose={() => setDialogState((current) => ({ ...current, isOpen: false }))}
        onCreated={storeActionRequest}
      />
    </Card>
  )
}
