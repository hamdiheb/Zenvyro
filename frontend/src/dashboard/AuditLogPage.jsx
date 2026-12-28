import { useCallback, useEffect, useRef, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { listAuditEvents } from '../api/auditLogApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useStaffMembers } from '../hooks/useStaffMembers.js'
import { describeAuditActor, describeAuditEvent } from '../utils/auditEventSentences.js'
import { formatEuropeanDateTime } from '../utils/dateFormatting.js'
import { readDay, startOfDay } from '../utils/dayBounds.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { DataTable } from '../components/ui/DataTable'
import { EmptyState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'
import { SkeletonRows } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import styles from './AuditLogPage.module.css'

const KIND_OPTIONS = [
  { value: '', label: 'All activity' },
  { value: 'auth', label: 'Sign-ins and accounts' },
  { value: 'team', label: 'Team' },
  { value: 'business', label: 'Business settings' },
  { value: 'widget', label: 'Chat widget' },
  { value: 'ai', label: 'AI settings' },
  { value: 'customer', label: 'Customers' },
  { value: 'action_request', label: 'Requests' },
  { value: 'integration', label: 'Integrations' },
]
const NO_FILTERS = { action: '', actorUserId: '', from: '', to: '' }

// Activity log (#211): what the team did in the workspace, newest first. Owners and admins only.
export function AuditLogPage() {
  useDocumentTitle('Activity log')
  const { currentUser } = useCurrentUser()
  return (
    <StaffPage title="Activity log" subtitle="Who signed in, invited, removed or changed settings. Kept for 2 years.">
      {isStaffManager(currentUser) ? (
        <AuditLogContent />
      ) : (
        <Card>
          <EmptyState
            icon={<ClipboardList size={24} />}
            title="Only owners and admins can see the activity log"
            description="Ask an owner or admin if you need to know who changed something."
          />
        </Card>
      )}
    </StaffPage>
  )
}

function AuditLogContent() {
  const { staffMembers, nameFor } = useStaffMembers()
  const [filters, setFilters] = useState(NO_FILTERS)
  // events is null until the first page of these filters arrives.
  const [state, setState] = useState({ filterKey: '', events: null, nextCursor: null, errorMessage: '' })
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const filterKey = JSON.stringify(filters)
  const latestFilterKeyReference = useRef(filterKey)
  latestFilterKeyReference.current = filterKey

  const loadPage = useCallback(
    async (cursor) => {
      const requestedKey = JSON.stringify(filters)
      const response = await listAuditEvents({
        action: filters.action || undefined,
        actorUserId: filters.actorUserId || undefined,
        from: startOfDay(filters.from) || undefined,
        // The whole last day counts.
        until: startOfDay(filters.to, 1) || undefined,
        cursor,
      })
      return { requestedKey, response }
    },
    [filters],
  )

  useEffect(() => {
    let isCancelled = false
    loadPage()
      .then(({ requestedKey, response }) => {
        if (!isCancelled) {
          setState({ filterKey: requestedKey, events: response.events, nextCursor: response.nextCursor, errorMessage: '' })
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setState({ filterKey, events: [], nextCursor: null, errorMessage: error.message })
        }
      })
    return () => {
      isCancelled = true
    }
  }, [loadPage, filterKey])

  const loadMore = async () => {
    setIsLoadingMore(true)
    try {
      const { requestedKey, response } = await loadPage(state.nextCursor)
      // An answer for filters that were changed meanwhile is dropped.
      if (requestedKey === latestFilterKeyReference.current) {
        setState((current) => ({ ...current, events: [...current.events, ...response.events], nextCursor: response.nextCursor }))
      }
    } catch (error) {
      setState((current) => ({ ...current, errorMessage: error.message }))
    } finally {
      setIsLoadingMore(false)
    }
  }

  const change = (changes) => setFilters((current) => ({ ...current, ...changes, from: readDay(changes.from ?? current.from), to: readDay(changes.to ?? current.to) }))
  const personOptions = [{ value: '', label: 'Anyone' }, ...staffMembers.map(({ id, name }) => ({ value: id, label: name }))]
  const isCurrent = state.filterKey === filterKey
  const hasFilters = Object.values(filters).some(Boolean)

  const columns = [
    { key: 'createdAt', header: 'When', width: '170px', render: (event) => formatEuropeanDateTime(event.createdAt) },
    { key: 'actor', header: 'Who', width: '200px', render: describeAuditActor },
    { key: 'what', header: 'What', render: (event) => describeAuditEvent(event, nameFor) },
  ]

  let content
  if (!isCurrent || !state.events) {
    content = <SkeletonRows />
  } else if (state.errorMessage && state.events.length === 0) {
    content = (
      <p className={styles.errorText} role="alert">
        {state.errorMessage}
      </p>
    )
  } else if (state.events.length === 0) {
    content = (
      <EmptyState
        icon={<ClipboardList size={24} />}
        title={hasFilters ? 'Nothing matches these filters' : 'Nothing recorded yet'}
        description={hasFilters ? 'Try another kind, person or dates.' : 'Sign-ins, invitations and settings changes will show up here.'}
      />
    )
  } else {
    content = (
      <>
        <DataTable columns={columns} rows={state.events} getRowId={(event) => event.id} caption="Activity log" />
        {state.errorMessage && (
          <p className={styles.errorText} role="alert">
            {state.errorMessage}
          </p>
        )}
        {state.nextCursor && (
          <div className={styles.more}>
            <Button variant="secondary" onClick={loadMore} isLoading={isLoadingMore}>
              Load older activity
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <div className={styles.layout}>
      <div className={styles.filters} role="group" aria-label="Filters">
        <Select label="Kind of activity" options={KIND_OPTIONS} value={filters.action} onChange={(action) => change({ action })} />
        <Select label="Person" options={personOptions} value={filters.actorUserId} onChange={(actorUserId) => change({ actorUserId })} />
        <TextInput label="From" type="date" max={filters.to || undefined} value={filters.from} onChange={(event) => change({ from: event.target.value })} />
        <TextInput label="To" type="date" min={filters.from || undefined} value={filters.to} onChange={(event) => change({ to: event.target.value })} />
        {hasFilters && (
          <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
            Clear filters
          </Button>
        )}
      </div>
      <Card padding="none">{content}</Card>
    </div>
  )
}
