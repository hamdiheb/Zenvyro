import { useState } from 'react'
import { Inbox, Search, SlidersHorizontal } from 'lucide-react'
import { Tabs } from '../../ui/Tabs'
import { Select } from '../../ui/Select'
import { TextInput } from '../../ui/TextInput'
import { Button } from '../../ui/Button'
import { Spinner } from '../../ui/Spinner'
import { EmptyState } from '../../ui/EmptyState'
import { ConversationFilters } from '../ConversationFilters'
import { ConversationListItem } from '../ConversationListItem'
import styles from './ConversationListPane.module.css'

const SEARCH_MAXIMUM_LENGTH = 100

const VIEW_TABS = [
  { value: 'mine', label: 'Mine' },
  { value: 'unassigned', label: 'Unassigned' },
  { value: 'all', label: 'All' },
]

const STATUS_OPTIONS = [
  { value: '', label: 'All statuses' },
  { value: 'open', label: 'Open' },
  { value: 'pending', label: 'Pending' },
  { value: 'resolved', label: 'Resolved' },
  { value: 'escalated', label: 'Escalated' },
]

// The left inbox pane: search over every conversation, Mine / Unassigned / All tabs, a status filter, more filters
// (#223) and the paginated conversation list. The API has no counts, so only the active tab shows
// how many conversations are loaded ("25+" when more pages exist).
export function ConversationListPane({
  view,
  status,
  onViewChange,
  onStatusChange,
  searchText,
  onSearchTextChange,
  moreFilters,
  onMoreFiltersChange,
  labels,
  staffMembers,
  teams,
  conversations,
  unreadCounts,
  isLoading,
  isLoadingMore,
  hasMore,
  errorMessage,
  onLoadMore,
  selectedConversationId,
  onSelectConversation,
}) {
  const activeFilterCount = Object.values(moreFilters).filter(Boolean).length
  const [isFiltersOpen, setIsFiltersOpen] = useState(activeFilterCount > 0)
  const isFiltered = Boolean(searchText.trim()) || activeFilterCount > 0

  const viewTabs = VIEW_TABS.map((tab) => ({
    ...tab,
    count: tab.value === view && !isLoading ? `${conversations.length}${hasMore ? '+' : ''}` : undefined,
  }))

  return (
    <section className={styles.pane} aria-label="Conversations">
      <div className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className={styles.title}>Conversations</h2>
          <Select
            label="Filter by status"
            size="small"
            options={STATUS_OPTIONS}
            value={status}
            onChange={onStatusChange}
          />
        </div>
        <TextInput
          aria-label="Search conversations"
          placeholder="Search names and messages"
          leadingIcon={<Search size={16} />}
          value={searchText}
          maxLength={SEARCH_MAXIMUM_LENGTH}
          onChange={(event) => onSearchTextChange(event.target.value)}
          trailingAction={
            <button
              type="button"
              className={styles.filterButton}
              aria-expanded={isFiltersOpen}
              onClick={() => setIsFiltersOpen((isOpen) => !isOpen)}
            >
              <SlidersHorizontal size={16} aria-hidden="true" />
              <span className="visuallyHidden">More filters</span>
              {activeFilterCount > 0 && (
                <span className={styles.filterCount}>
                  {activeFilterCount}
                  <span className="visuallyHidden"> active</span>
                </span>
              )}
            </button>
          }
        />
        {isFiltersOpen && (
          <ConversationFilters filters={moreFilters} labels={labels} staffMembers={staffMembers} teams={teams} onChange={onMoreFiltersChange} />
        )}
        <Tabs tabs={viewTabs} activeValue={view} onChange={onViewChange} label="Conversation views" />
      </div>

      <div className={styles.listArea}>
        {isLoading && (
          <div className={styles.centered}>
            <Spinner />
          </div>
        )}
        {!isLoading && errorMessage && (
          <p className={styles.errorMessage} role="alert">
            {errorMessage}
          </p>
        )}
        {!isLoading && !errorMessage && conversations.length === 0 && (
          <EmptyState
            icon={<Inbox size={24} />}
            title={isFiltered ? 'No matching conversations' : 'No conversations in this view'}
            description={
              isFiltered ? 'Try other words, or fewer filters.' : 'New chats from your website will show up here.'
            }
          />
        )}
        {!isLoading && conversations.length > 0 && (
          <ul>
            {conversations.map((conversation) => (
              <ConversationListItem
                key={conversation.id}
                conversation={conversation}
                unreadCount={unreadCounts[conversation.id]}
                isSelected={conversation.id === selectedConversationId}
                onSelect={onSelectConversation}
              />
            ))}
          </ul>
        )}
        {!isLoading && hasMore && (
          <div className={styles.loadMore}>
            <Button variant="ghost" size="small" onClick={onLoadMore} isLoading={isLoadingMore}>
              Load more conversations
            </Button>
          </div>
        )}
      </div>
    </section>
  )
}
