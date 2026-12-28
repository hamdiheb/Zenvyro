import { useMemo } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Contact, MessageSquare } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { useConversationList } from '../hooks/useConversationList.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useCustomer } from '../hooks/useCustomer.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { formatEuropeanDate } from '../utils/dateFormatting.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { ConversationListItem } from '../components/inbox/ConversationListItem'
import { CustomerBlockCard } from '../components/inbox/CustomerBlockCard'
import { CustomerDataCard } from '../components/inbox/CustomerDataCard'
import { StaffPage } from '../components/layout/StaffPage'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonRows } from '../components/ui/Skeleton'
import styles from './CustomerPage.module.css'

const CUSTOMERS_PATH = '/dashboard/customers'

// One customer with their past conversations (#231). Owners and admins also block them and handle their data here.
export function CustomerPage() {
  const { customerId } = useParams()
  return <CustomerProfile key={customerId} customerId={customerId} />
}

function CustomerProfile({ customerId }) {
  useDocumentTitle(t('Customer'))
  const navigate = useNavigate()
  const { currentUser } = useCurrentUser()
  const { customer, isLoading, errorMessage, reload } = useCustomer(customerId)

  if (isLoading || !customer) {
    return (
      <StaffPage title={t('Customer')}>
        <Card padding="none">
          {isLoading ? (
            <SkeletonRows rowCount={4} columnCount={2} label={t('Loading the customer')} />
          ) : (
            <EmptyState
              icon={<Contact size={24} />}
              title={t('This customer could not be opened')}
              description={errorMessage}
              action={<Link to={CUSTOMERS_PATH}>{t('All customers')}</Link>}
            />
          )}
        </Card>
      </StaffPage>
    )
  }

  return (
    <StaffPage title={customer.name || t('Website visitor')} subtitle={customer.isBlocked ? t('Blocked. Their chat is closed.') : t('Customer')}>
      <div className={styles.layout}>
        <CustomerConversations customerId={customerId} currentUserId={currentUser?.id} />
        <div className={styles.side}>
          <Card title={t('Details')} padding="small">
            <dl className={styles.facts}>
              <dt>{t('Email')}</dt>
              <dd>{customer.email ?? t('Not given')}</dd>
              <dt>{t('First seen')}</dt>
              <dd>{formatEuropeanDate(customer.createdAt)}</dd>
              <dt>{t('Conversations')}</dt>
              <dd>{customer.conversationCount}</dd>
            </dl>
          </Card>
          {isStaffManager(currentUser) && (
            <>
              <CustomerBlockCard customerId={customer.id} isBlocked={customer.isBlocked} onChanged={reload} />
              <CustomerDataCard
                customerId={customer.id}
                customerName={customer.name}
                onCustomerDeleted={() => navigate(CUSTOMERS_PATH, { replace: true })}
              />
            </>
          )}
        </div>
      </div>
    </StaffPage>
  )
}

function CustomerConversations({ customerId, currentUserId }) {
  const navigate = useNavigate()
  const filters = useMemo(() => ({ view: 'all', customerId }), [customerId])
  const { conversations, isLoading, errorMessage, hasMore, isLoadingMore, loadMore } = useConversationList(filters, currentUserId)

  return (
    <Card padding="none" className={styles.conversations} aria-labelledby="customer-conversations-title">
      <h2 id="customer-conversations-title" className={styles.sectionTitle}>
        {t('Conversations')}
      </h2>
      {isLoading && <SkeletonRows rowCount={3} columnCount={3} label={t('Loading the conversations')} />}
      {!isLoading && errorMessage && (
        <EmptyState icon={<MessageSquare size={24} />} title={t('The conversations could not be loaded')} description={errorMessage} />
      )}
      {!isLoading && !errorMessage && conversations.length === 0 && (
        <EmptyState icon={<MessageSquare size={24} />} title={t('No conversations')} description={t('This customer has not written yet.')} />
      )}
      <ul>
        {conversations.map((conversation) => (
          <ConversationListItem
            key={conversation.id}
            conversation={conversation}
            isSelected={false}
            onSelect={(conversationId) => navigate(`/agent/conversations/${conversationId}`)}
          />
        ))}
      </ul>
      {hasMore && (
        <div className={styles.more}>
          <Button variant="ghost" size="small" onClick={loadMore} isLoading={isLoadingMore}>
            {t('Load more conversations')}
          </Button>
        </div>
      )}
    </Card>
  )
}
