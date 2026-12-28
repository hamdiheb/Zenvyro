import { Link } from 'react-router-dom'
import { X } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { IconButton } from '../../ui/IconButton'
import { AiSignalsCard } from '../AiSignalsCard'
import { ConversationActionsCard } from '../ConversationActionsCard'
import { ConversationActivityCard } from '../ConversationActivityCard'
import { CustomerOriginCard } from '../CustomerOriginCard'
import { CustomerRatingCard } from '../CustomerRatingCard'
import { CustomerDataCard } from '../CustomerDataCard'
import { CustomerBlockCard } from '../CustomerBlockCard'
import { CustomerIdentityCard } from '../CustomerIdentityCard'
import { OrderHistoryCard } from '../OrderHistoryCard'
import { ConversationRequestsCard } from '../../requests/ConversationRequestsCard'
import styles from './ConversationDetailsPane.module.css'

// The right inbox pane. The order history comes from the connected shop (#218).
// canManageCustomerData: owners and admins also decide on requests (#236), block the customer (#166) and export or delete their data (#203).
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
    <aside className={styles.detailsPane} aria-label={t('Conversation details')}>
      <div className={styles.header}>
        <h3 className={styles.title}>{t('Details')}</h3>
        <IconButton label={t('Hide details')} size="small" onClick={onClose}>
          <X size={16} aria-hidden="true" />
        </IconButton>
      </div>
      <div className={styles.cards}>
        <Link to={`/dashboard/customers/${conversation.customerId}`} className={styles.profileLink}>
          {t('Customer profile and past conversations')}
        </Link>
        <ConversationActionsCard conversation={conversation} nameFor={nameFor} {.../** @type {any} */ (actionsCardProperties)} />
        <ConversationRequestsCard key={`requests-${conversation.id}`} conversationId={conversation.id} canDecide={canManageCustomerData} />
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
          hasEarlier={activity.hasEarlier}
          isLoadingEarlier={activity.isLoadingEarlier}
          onLoadEarlier={activity.loadEarlier}
          nameFor={nameFor}
        />
        {canManageCustomerData && (
          <CustomerBlockCard key={`block-${conversation.customerId}`} customerId={conversation.customerId} isBlocked={Boolean(conversation.isCustomerBlocked)} />
        )}
        {canManageCustomerData && (
          <CustomerDataCard
            key={conversation.customerId}
            customerId={conversation.customerId}
            customerName={conversation.customerName}
            onCustomerDeleted={onCustomerDeleted}
          />
        )}
        <OrderHistoryCard conversationId={conversation.id} />
      </div>
    </aside>
  )
}
