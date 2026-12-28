import { useEffect, useState } from 'react'
import { BarChart3 } from 'lucide-react'
import { t } from '../i18n/staffTexts.js'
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
  { value: '7', label: t('Last 7 days') },
  { value: '30', label: t('Last 30 days') },
  { value: '90', label: t('Last 90 days') },
  { value: 'custom', label: t('Choose dates') },
]

// Analytics (#215): how the support and the AI are doing. Owners and admins only.
export function AnalyticsPage() {
  useDocumentTitle(t('Analytics'))
  const { currentUser } = useCurrentUser()
  return (
    <StaffPage title={t('Analytics')} subtitle={t('Exact counts for the days you choose. Days are counted in UTC.')}>
      {isStaffManager(currentUser) ? (
        <AnalyticsContent />
      ) : (
        <Card>
          <EmptyState
            icon={<BarChart3 size={24} />}
            title={t('Only owners and admins can see the analytics')}
            description={t('Ask an owner or admin how the support is doing.')}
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
    content = <p className={styles.errorText} role="alert">{t('Choose a first day that is not after the last day.')}</p>
  } else if (state.rangeKey !== rangeKey) {
    content = <SkeletonRows />
  } else if (state.errorMessage) {
    content = <p className={styles.errorText} role="alert">{state.errorMessage}</p>
  } else {
    content = <AnalyticsReport data={state.data} />
  }

  return (
    <div className={styles.layout}>
      <div className={styles.filters} role="group" aria-label={t('Days')}>
        <Select label={t('Period')} options={PRESETS} value={preset} onChange={choosePreset} />
        <TextInput label={t('From')} type="date" max={range.to || undefined} value={range.from} onChange={(event) => changeDay('from', event.target.value)} />
        <TextInput label={t('To')} type="date" min={range.from || undefined} value={range.to} onChange={(event) => changeDay('to', event.target.value)} />
      </div>
      {content}
    </div>
  )
}

function AnalyticsReport({ data }) {
  const { volume, resolvedBy, firstReplySeconds, resolutionSeconds, escalations, rules, csat, aiUsage } = data
  const resolvedTotal = resolvedBy.aiOnly + resolvedBy.withPerson
  const ruleRows = [
    ...rules.followed.map((rule) => ({ key: rule.ruleId, label: rule.title ?? t('A rule that was deleted'), total: rule.total })),
  ]
  const keywordRows = rules.keywordsMatched.map((row) => ({ key: row.keyword, label: `"${row.keyword}"`, total: row.total }))
  const period = t('{{firstDay}} to {{lastDay}}', { firstDay: formatEuropeanDate(data.range.firstDay), lastDay: formatEuropeanDate(data.range.lastDay) })

  return (
    <div className={styles.report}>
      <div className={styles.tiles}>
        <StatTile label={t('New conversations')} value={formatCount(volume.created)} note={t('{{resolved}} resolved', { resolved: formatCount(volume.resolved) })} />
        <StatTile
          label={t('Resolved by the AI alone')}
          value={formatShare(resolvedBy.aiOnly, resolvedTotal)}
          note={resolvedTotal === 0 ? t('No resolved conversations') : t('{{aiOnly}} of {{resolvedTotal}} resolved', { aiOnly: formatCount(resolvedBy.aiOnly), resolvedTotal: formatCount(resolvedTotal) })}
        />
        <StatTile
          label={t('First reply, typical')}
          value={formatDuration(firstReplySeconds.median)}
          note={firstReplySeconds.measured === 0 ? t('Nothing measured') : t('9 in 10 within {{p90}}', { p90: formatDuration(firstReplySeconds.p90) })}
        />
        <StatTile
          label={t('Time to resolve, typical')}
          value={formatDuration(resolutionSeconds.median)}
          note={resolutionSeconds.measured === 0 ? t('Nothing measured') : t('9 in 10 within {{p90}}', { p90: formatDuration(resolutionSeconds.p90) })}
        />
        <StatTile
          label={t('Customer rating')}
          value={csat.average === null ? '-' : `${csat.average} / 5`}
          note={csat.ratings === 0 ? t('No ratings') : t('{{ratings}} ratings', { ratings: formatCount(csat.ratings) })}
        />
        <StatTile label={t('Handed to a person')} value={formatCount(escalations.total)} note={t('{{reviewBypasses}} reviews skipped by the team', { reviewBypasses: formatCount(data.reviewBypasses) })} />
      </div>

      <Card>
        <DailyBars
          title={t('Conversations per day, {{period}}', { period })}
          days={volume.days}
          series={[
            { key: 'created', label: t('New'), className: 'primary' },
            { key: 'resolved', label: t('Resolved'), className: 'secondary' },
          ]}
        />
      </Card>

      <div className={styles.columns}>
        <Card>
          <BarList
            title={t('Why the AI handed over')}
            rows={escalations.reasons.map((row) => ({ key: row.code, label: row.label, total: row.total }))}
            emptyText={t('No hand-overs in these days.')}
          />
        </Card>
        <Card>
          <BarList
            title={t('Customer ratings')}
            rows={csat.scores.filter((row) => row.total > 0).reverse().map((row) => ({ key: row.score, label: t('{{score}} of 5', { score: row.score }), total: row.total }))}
            emptyText={t('No ratings in these days.')}
          />
        </Card>
        <Card>
          <BarList title={t('Business rules the AI followed')} rows={ruleRows} emptyText={t('No replies followed a rule in these days.')} />
        </Card>
        <Card>
          <BarList title={t('Keyword rules that matched')} rows={keywordRows} emptyText={t('No keyword rule matched in these days.')} />
        </Card>
      </div>

      <Card>
        <DailyBars
          title={t('AI calls per day: {{calls}} calls, {{tokens}} tokens, {{failed}} failed', {
              calls: formatCount(aiUsage.calls),
              tokens: formatCount(aiUsage.inputTokens + aiUsage.outputTokens),
              failed: formatCount(aiUsage.failedCalls),
            })}
          days={aiUsage.days}
          series={[{ key: 'calls', label: t('Calls'), className: 'primary' }]}
        />
      </Card>
    </div>
  )
}
