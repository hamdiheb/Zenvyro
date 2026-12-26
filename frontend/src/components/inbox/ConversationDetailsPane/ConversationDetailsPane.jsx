import { PackageSearch, X } from 'lucide-react'
import { Card } from '../../ui/Card'
import { IconButton } from '../../ui/IconButton'
import { AiSignalsCard } from '../AiSignalsCard'
import { ConversationActionsCard } from '../ConversationActionsCard'
import { ConversationActivityCard } from '../ConversationActivityCard'
import { CustomerOriginCard } from '../CustomerOriginCard'
import { CustomerRatingCard } from '../CustomerRatingCard'
import { CustomerDataCard } from '../CustomerDataCard'
import { CustomerIdentityCard } from '../CustomerIdentityCard'
import styles from './ConversationDetailsPane.module.css'

// The right inbox pane. Order history is a Week 3 slot (roadmap item 16).
// canManageCustomerData: owners and admins also get the customer's data export and deletion (#203).
export function ConversationDetailsPane({
  conversation,
  onClose,
  activity,
  nameFor,
  canManageCustomerData = false,
  onCustomerDeleted,
  ...actionsCardProperties
}) {
  return (
    <aside className={styles.detailsPane} aria-label="Conversation details">
      <div className={styles.header}>
        <h3 className={styles.title}>Details</h3>
        <IconButton label="Hide details" size="small" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <div className={styles.cards}>
        <ConversationActionsCard conversation={conversation} nameFor={nameFor} {...actionsCardProperties} />
        <CustomerRatingCard
          score={conversation.csatScore}
          comment={conversation.csatComment}
          ratedAt={conversation.csatRatedAt}
        />
        <AiSignalsCard category={conversation.category} sentiment={conversation.sentiment} />
        <CustomerIdentityCard isVerified={Boolean(conversation.isCustomerVerified)} externalId={conversation.customerExternalId} />
        <CustomerOriginCard origin={conversation.origin} />
        <ConversationActivityCard
          events={activity.events}
          isLoading={activity.isLoading}
          errorMessage={activity.errorMessage}
          nameFor={nameFor}
        />
        {canManageCustomerData && (
          <CustomerDataCard
            key={conversation.customerId}
            customerId={conversation.customerId}
            customerName={conversation.customerName}
            onCustomerDeleted={onCustomerDeleted}
          />
        )}
        <Card title="Order history" padding="small">
          <div className={styles.placeholder}>
            <PackageSearch size={18} aria-hidden="true" />
            <p>Orders from your store will appear here in Week 3.</p>
          </div>
        </Card>
      </div>
    </aside>
  )
}
