import { PackageSearch, X } from 'lucide-react'
import { Card } from '../../ui/Card'
import { IconButton } from '../../ui/IconButton'
import { ConversationActionsCard } from '../ConversationActionsCard'
import { ConversationActivityCard } from '../ConversationActivityCard'
import { CustomerOriginCard } from '../CustomerOriginCard'
import styles from './ConversationDetailsPane.module.css'

// The right inbox pane. Order history is a Week 3 slot (roadmap item 16).
export function ConversationDetailsPane({ conversation, onClose, activity, nameFor, ...actionsCardProperties }) {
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
        <CustomerOriginCard origin={conversation.origin} />
        <ConversationActivityCard
          events={activity.events}
          isLoading={activity.isLoading}
          errorMessage={activity.errorMessage}
          nameFor={nameFor}
        />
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
