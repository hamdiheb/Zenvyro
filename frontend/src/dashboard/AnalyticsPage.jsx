import { useEffect, useState } from 'react'
import { BarChart3 } from 'lucide-react'
import { getAnalytics } from '../api/analyticsApi.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { formatEuropeanDate } from '../utils/dateFormatting.js'
import { formatCount, formatDuration, formatShare } from '../utils/durationFormatting.js'
import { readDay, readPresetRange } from '../utils/dayBounds.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { Card } from '../components/ui/Card'
import { EmptyState } from '../components/ui/EmptyState'
import { Select } from '../components/ui/Select'
import { SkeletonRows } from '../components/ui/Skeleton'
import { TextInput } from '../components/ui/TextInput'
import { BarList, DailyBars, StatTile } from './analytics/AnalyticsCharts.jsx'
import styles from './AnalyticsPage.module.css'

const PRESETS = [
  { value: '7', label: 'Last 7 days' },
  { value: '30', label: 'Last 30 days' },
  { value: '90', label: 'Last 90 days' },
  { value: 'custom', label: 'Choose dates' },
]

// Analytics (#215): how the support and the AI are doing. Owners and admins only.
export function AnalyticsPage() {
  useDocumentTitle('Analytics')
  const { currentUser } = useCurrentUser()
  return (
    <StaffPage title="Analytics" subtitle="Exact counts for the days you choose. Days are counted in UTC.">
      {isStaffManager(currentUser) ? (
        <AnalyticsContent />
      ) : (
        <Card>
          <EmptyState
            icon={<BarChart3 size={24} />}
            title="Only owners and admins can see the analytics"
            description="Ask an owner or admin how the support is doing."
          />
        </Card>
      )}
    </StaffPage>
  )
}

function AnalyticsContent() {
  const [preset, setPreset] = useState('30')
  const [range, setRange] = useState(() => readPresetRange(30))
  const [state, setState] = useState({ rangeKey: '', data: null, errorMessage: '' })
  const rangeKey = `${range.from}|${range.to}`
  const isRangeValid = Boolean(range.from) && Boolean(range.to) && range.from <= range.to

  useEffect(() => {
    if (!isRangeValid) {
      return undefined
    }
    let isCancelled = false
    getAnalytics(range)
      .then((data) => !isCancelled && setState({ rangeKey, data, errorMessage: '' }))
      .catch((error) => !isCancelled && setState({ rangeKey, data: null, errorMessage: error.message }))
    return () => {
      isCancelled = true
    }
  }, [range, rangeKey, isRangeValid])

  const choosePreset = (value) => {
    setPreset(value)
    if (value !== 'custom') {
      setRange(readPresetRange(Number(value)))
    }
  }
  const changeDay = (name, value) => {
    setPreset('custom')
    setRange((current) => ({ ...current, [name]: readDay(value) }))
  }

  let content
  if (!isRangeValid) {
    content = <p className={styles.errorText} role="alert">Choose a first day that is not after the last day.</p>
  } else if (state.rangeKey !== rangeKey) {
    content = <SkeletonRows />
  } else if (state.errorMessage) {
    content = <p className={styles.errorText} role="alert">{state.errorMessage}</p>
  } else {
    content = <AnalyticsReport data={state.data} />
  }

  return (
    <div className={styles.layout}>
      <div className={styles.filters} role="group" aria-label="Days">
        <Select label="Period" options={PRESETS} value={preset} onChange={choosePreset} />
        <TextInput label="From" type="date" max={range.to || undefined} value={range.from} onChange={(event) => changeDay('from', event.target.value)} />
        <TextInput label="To" type="date" min={range.from || undefined} value={range.to} onChange={(event) => changeDay('to', event.target.value)} />
      </div>
      {content}
    </div>
  )
}

function AnalyticsReport({ data }) {
  const { volume, resolvedBy, firstReplySeconds, resolutionSeconds, escalations, rules, csat, aiUsage } = data
  const resolvedTotal = resolvedBy.aiOnly + resolvedBy.withPerson
  const ruleRows = [
    ...rules.followed.map((rule) => ({ key: rule.ruleId, label: rule.title ?? 'A rule that was deleted', total: rule.total })),
  ]
  const keywordRows = rules.keywordsMatched.map((row) => ({ key: row.keyword, label: `"${row.keyword}"`, total: row.total }))
  const period = `${formatEuropeanDate(data.range.firstDay)} to ${formatEuropeanDate(data.range.lastDay)}`

  return (
    <div className={styles.report}>
      <div className={styles.tiles}>
        <StatTile label="New conversations" value={formatCount(volume.created)} note={`${formatCount(volume.resolved)} resolved`} />
        <StatTile
          label="Resolved by the AI alone"
          value={formatShare(resolvedBy.aiOnly, resolvedTotal)}
          note={resolvedTotal === 0 ? 'No resolved conversations' : `${formatCount(resolvedBy.aiOnly)} of ${formatCount(resolvedTotal)} resolved`}
        />
        <StatTile
          label="First reply, typical"
          value={formatDuration(firstReplySeconds.median)}
          note={firstReplySeconds.measured === 0 ? 'Nothing measured' : `9 in 10 within ${formatDuration(firstReplySeconds.p90)}`}
        />
        <StatTile
          label="Time to resolve, typical"
          value={formatDuration(resolutionSeconds.median)}
          note={resolutionSeconds.measured === 0 ? 'Nothing measured' : `9 in 10 within ${formatDuration(resolutionSeconds.p90)}`}
        />
        <StatTile
          label="Customer rating"
          value={csat.average === null ? '-' : `${csat.average} / 5`}
          note={csat.ratings === 0 ? 'No ratings' : `${formatCount(csat.ratings)} ratings`}
        />
        <StatTile label="Handed to a person" value={formatCount(escalations.total)} note={`${formatCount(data.reviewBypasses)} reviews skipped by the team`} />
      </div>

      <Card>
        <DailyBars
          title={`Conversations per day, ${period}`}
          days={volume.days}
          series={[
            { key: 'created', label: 'New', className: 'primary' },
            { key: 'resolved', label: 'Resolved', className: 'secondary' },
          ]}
        />
      </Card>

      <div className={styles.columns}>
        <Card>
          <BarList
            title="Why the AI handed over"
            rows={escalations.reasons.map((row) => ({ key: row.code, label: row.label, total: row.total }))}
            emptyText="No hand-overs in these days."
          />
        </Card>
        <Card>
          <BarList
            title="Customer ratings"
            rows={csat.scores.filter((row) => row.total > 0).reverse().map((row) => ({ key: row.score, label: `${row.score} of 5`, total: row.total }))}
            emptyText="No ratings in these days."
          />
        </Card>
        <Card>
          <BarList title="Business rules the AI followed" rows={ruleRows} emptyText="No replies followed a rule in these days." />
        </Card>
        <Card>
          <BarList title="Keyword rules that matched" rows={keywordRows} emptyText="No keyword rule matched in these days." />
        </Card>
      </div>

      <Card>
        <DailyBars
          title={`AI calls per day: ${formatCount(aiUsage.calls)} calls, ${formatCount(aiUsage.inputTokens + aiUsage.outputTokens)} tokens${aiUsage.failedCalls > 0 ? `, ${formatCount(aiUsage.failedCalls)} failed` : ''}`}
          days={aiUsage.days}
          series={[{ key: 'calls', label: 'Calls', className: 'primary' }]}
        />
      </Card>
    </div>
  )
}
