import { Link } from 'react-router-dom'
import { CircleCheck } from 'lucide-react'
import { ConversationListItem } from '../../inbox/ConversationListItem'
import { Card } from '../../ui/Card'
import { SkeletonRows } from '../../ui/Skeleton'
import styles from './EscalatedConversations.module.css'

const MAXIMUM_SHOWN = 5

// The customers waiting for a person, first on the Overview because nobody else will answer them.
// conversations: null when the request failed. isCapped: there are more than one page of them.
export function EscalatedConversations({ conversations, isCapped = false, isLoading = false, onSelect }) {
  if (isLoading) {
    return (
      <Card padding="none">
        <SkeletonRows rowCount={2} columnCount={3} label="Loading escalated conversations" />
      </Card>
    )
  }
  if (!conversations) {
    return (
      <Card>
        <p role="status">
          The escalated conversations could not be loaded. <Link to="/agent?status=escalated" className={styles.link}>Open them in the inbox</Link>
        </p>
      </Card>
    )
  }
  if (conversations.length === 0) {
    return (
      <Card>
        <p className={styles.allClear}>
          <CircleCheck size={18} className={styles.allClearIcon} aria-hidden="true" />
          No customer is waiting for a person.
        </p>
      </Card>
    )
  }

  const total = `${conversations.length}${isCapped ? '+' : ''}`
  return (
    <Card padding="none" className={styles.card} aria-labelledby="escalated-conversations-title">
      <header className={styles.header}>
        <h2 id="escalated-conversations-title" className={styles.title}>
          {conversations.length === 1 ? '1 customer is waiting for a person' : `${total} customers are waiting for a person`}
        </h2>
        {conversations.length > MAXIMUM_SHOWN && (
          <Link to="/agent?status=escalated" className={styles.link}>See all</Link>
        )}
      </header>
      <ul className={styles.list}>
        {conversations.slice(0, MAXIMUM_SHOWN).map((conversation) => (
          <ConversationListItem key={conversation.id} conversation={conversation} isSelected={false} onSelect={onSelect} />
        ))}
      </ul>
    </Card>
  )
}
