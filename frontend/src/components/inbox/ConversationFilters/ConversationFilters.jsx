import { t } from '../../../i18n/staffTexts.js'
import { Button } from '../../ui/Button'
import { Select } from '../../ui/Select'
import { TextInput } from '../../ui/TextInput'
import styles from './ConversationFilters.module.css'

// Label, assignee, team (#230) and date filters of the inbox (#223). filters: { labelId, assigneeId, teamId, from, to }, '' when not set;
// from and to are days such as 2027-03-15. onChange gets only what changed.
export function ConversationFilters({ filters, labels, staffMembers, teams, onChange }) {
  const labelOptions = [{ value: '', label: t('Any label') }, ...labels.map(({ id, name }) => ({ value: id, label: name }))]
  const assigneeOptions = [
    { value: '', label: t('Any assignee') },
    ...staffMembers.map(({ id, name }) => ({ value: id, label: name })),
  ]
  const teamOptions = [{ value: '', label: t('Any team') }, ...teams.map(({ id, name }) => ({ value: id, label: name }))]
  const hasFilters = Object.values(filters).some(Boolean)

  return (
    <div className={styles.filters} role="group" aria-label={t('More filters')}>
      <Select label={t('Label')} size="small" options={labelOptions} value={filters.labelId} onChange={(labelId) => onChange({ labelId })} />
      <Select
        label={t('Assignee')}
        size="small"
        options={assigneeOptions}
        value={filters.assigneeId}
        onChange={(assigneeId) => onChange({ assigneeId })}
      />
      {(teams.length > 0 || filters.teamId) && (
        <Select
          label={t('Team')}
          size="small"
          className={styles.wide}
          options={teamOptions}
          value={filters.teamId}
          onChange={(teamId) => onChange({ teamId })}
        />
      )}
      <TextInput
        label={t('Last message from')}
        type="date"
        max={filters.to || undefined}
        value={filters.from}
        onChange={(event) => onChange({ from: event.target.value })}
      />
      <TextInput
        label={t('Last message to')}
        type="date"
        min={filters.from || undefined}
        value={filters.to}
        onChange={(event) => onChange({ to: event.target.value })}
      />
      {hasFilters && (
        <Button variant="ghost" size="small" onClick={() => onChange({ labelId: '', assigneeId: '', teamId: '', from: '', to: '' })}>
          {t('Clear filters')}
        </Button>
      )}
    </div>
  )
}
