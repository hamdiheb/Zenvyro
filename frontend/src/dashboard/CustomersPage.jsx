import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Contact, Search } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
import { useCustomers } from '../hooks/useCustomers.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { formatEuropeanDate } from '../utils/dateFormatting.js'
import { StaffPage } from '../components/layout/StaffPage'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { SkeletonRows } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import styles from './DashboardTablePage.module.css'

const COLUMNS = [
  {
    key: 'name',
    header: t('Customer'),
    render: (customer) => <span className={styles.primaryText}>{customer.name || t('Website visitor')}</span>,
  },
  { key: 'email', header: t('Email'), render: (customer) => customer.email ?? '-' },
  { key: 'conversations', header: t('Conversations'), width: 130, align: 'end', render: (customer) => customer.conversationCount },
  {
    key: 'last',
    header: t('Last active'),
    width: 130,
    render: (customer) => (customer.lastConversationAt ? formatEuropeanDate(customer.lastConversationAt) : '-'),
  },
  { key: 'status', header: t('Status'), width: 100, render: (customer) => (customer.isBlocked ? t('Blocked') : '') },
]

// Everyone who wrote to the business (#231), for every staff role.
export function CustomersPage() {
  useDocumentTitle(t('Customers'))
  const navigate = useNavigate()
  const [searchText, setSearchText] = useState('')
  const { customers, isLoading, errorMessage, hasMore, isSearching, isLoadingMore, loadMore } = useCustomers(searchText)

  return (
    <StaffPage title={t('Customers')} subtitle={t('Everyone who wrote to you, newest first.')}>
      <div className={styles.toolbar}>
        <TextInput
          label={t('Search customers')}
          type="search"
          placeholder={t('Search by name or email')}
          leadingIcon={<Search size={16} />}
          value={searchText}
          maxLength={100}
          onChange={(event) => setSearchText(event.target.value)}
        />
      </div>

      <Card padding="none">
        {isLoading && <SkeletonRows rowCount={5} columnCount={4} label={t('Loading customers')} />}
        {!isLoading && errorMessage && <EmptyState icon={<Contact size={24} />} title={t('The customers could not be loaded')} description={errorMessage} />}
        {!isLoading && !errorMessage && customers.length === 0 && (
          <EmptyState
            icon={<Contact size={24} />}
            title={isSearching ? t('No customer matches your search') : t('No customers yet')}
            description={isSearching ? t('Try part of the name or the email.') : t('People show up here after their first message in the chat.')}
          />
        )}
        {customers.length > 0 && (
          <DataTable
            caption={t('Customers')}
            columns={COLUMNS}
            rows={customers}
            getRowId={(customer) => customer.id}
            onRowClick={(customer) => navigate(`/dashboard/customers/${customer.id}`)}
          />
        )}
        {hasMore && (
          <p className={styles.footnote}>
            <Button variant="ghost" size="small" onClick={loadMore} isLoading={isLoadingMore}>
              {t('Load more customers')}
            </Button>
          </p>
        )}
      </Card>
    </StaffPage>
  )
}
