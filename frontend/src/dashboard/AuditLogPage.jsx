import { useCallback, useEffect, useRef, useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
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
  { value: '', label: t('All activity') },
  { value: 'auth', label: t('Sign-ins and accounts') },
  { value: 'team', label: t('Team') },
  { value: 'business', label: t('Business settings') },
  { value: 'widget', label: t('Chat widget') },
  { value: 'ai', label: t('AI settings') },
  { value: 'customer', label: t('Customers') },
  { value: 'action_request', label: t('Requests') },
  { value: 'integration', label: t('Integrations') },
]
const NO_FILTERS = { action: '', actorUserId: '', from: '', to: '' }

// Activity log (#211): what the team did in the workspace, newest first. Owners and admins only.
export function AuditLogPage() {
  useDocumentTitle(t('Activity log'))
  const { currentUser } = useCurrentUser()
  return (
    <StaffPage title={t('Activity log')} subtitle={t('Who signed in, invited, removed or changed settings. Kept for 2 years.')}>
      {isStaffManager(currentUser) ? (
        <AuditLogContent />
      ) : (
        <Card>
          <EmptyState
            icon={<ClipboardList size={24} />}
            title={t('Only owners and admins can see the activity log')}
            description={t('Ask an owner or admin if you need to know who changed something.')}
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
  const personOptions = [{ value: '', label: t('Anyone') }, ...staffMembers.map(({ id, name }) => ({ value: id, label: name }))]
  const isCurrent = state.filterKey === filterKey
  const hasFilters = Object.values(filters).some(Boolean)

  const columns = [
    { key: 'createdAt', header: t('When'), width: '170px', render: (event) => formatEuropeanDateTime(event.createdAt) },
    { key: 'actor', header: t('Who'), width: '200px', render: describeAuditActor },
    { key: 'what', header: t('What'), render: (event) => describeAuditEvent(event, nameFor) },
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
        title={hasFilters ? t('Nothing matches these filters') : t('Nothing recorded yet')}
        description={hasFilters ? t('Try another kind, person or dates.') : t('Sign-ins, invitations and settings changes will show up here.')}
      />
    )
  } else {
    content = (
      <>
        <DataTable columns={columns} rows={state.events} getRowId={(event) => event.id} caption={t('Activity log')} />
        {state.errorMessage && (
          <p className={styles.errorText} role="alert">
            {state.errorMessage}
          </p>
        )}
        {state.nextCursor && (
          <div className={styles.more}>
            <Button variant="secondary" onClick={loadMore} isLoading={isLoadingMore}>
              {t('Load older activity')}
            </Button>
          </div>
        )}
      </>
    )
  }

  return (
    <div className={styles.layout}>
      <div className={styles.filters} role="group" aria-label={t('Filters')}>
        <Select label={t('Kind of activity')} options={KIND_OPTIONS} value={filters.action} onChange={(action) => change({ action })} />
        <Select label={t('Person')} options={personOptions} value={filters.actorUserId} onChange={(actorUserId) => change({ actorUserId })} />
        <TextInput label={t('From')} type="date" max={filters.to || undefined} value={filters.from} onChange={(event) => change({ from: event.target.value })} />
        <TextInput label={t('To')} type="date" min={filters.from || undefined} value={filters.to} onChange={(event) => change({ to: event.target.value })} />
        {hasFilters && (
          <Button variant="ghost" onClick={() => setFilters(NO_FILTERS)}>
            {t('Clear filters')}
          </Button>
        )}
      </div>
      <Card padding="none">{content}</Card>
    </div>
  )
}
