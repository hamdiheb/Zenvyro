import { useCallback, useState } from 'react'
import { ArrowRight, Plus, UserMinus } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { Avatar } from '../../ui/Avatar'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { LabelChip } from '../../ui/LabelChip'
import { Select } from '../../ui/Select'
import { LabelPickerPopover } from '../LabelPickerPopover'
import styles from './ConversationActionsCard.module.css'

// Assignment offers "Assign to me" and "Unassign". nameFor turns another agent's id into their name.
function describeAssignee(assignedAgentId, currentUser, nameFor) {
  if (!assignedAgentId) {
    return { name: t('Unassigned'), isAssigned: false }
  }
  if (assignedAgentId === currentUser?.id) {
    return { name: t('{{name}} (you)', { name: currentUser.name }), avatarName: currentUser.name, isAssigned: true }
  }
  const assigneeName = nameFor(assignedAgentId) || t('Another agent')
  return { name: assigneeName, avatarName: assigneeName, isAssigned: true }
}

// teams: the team choice shows only when the workspace has teams (#230).
export function ConversationActionsCard({
  conversation,
  currentUser,
  nameFor,
  isAssigneeOnline = false,
  allLabels,
  isSaving,
  onAssignToMe,
  onUnassign,
  onSetLabels,
  teams = /** @type {{ id: string, name: string }[]} */ ([]),
  onSetTeam,
  onCreateLabel,
}) {
  const [isPickerOpen, setIsPickerOpen] = useState(false)
  const assignee = describeAssignee(conversation.assignedAgentId, currentUser, nameFor)
  const isAssignedToMe = conversation.assignedAgentId === currentUser?.id
  const appliedLabels = conversation.labels || []
  const appliedLabelIds = appliedLabels.map((label) => label.id)

  const closePicker = useCallback(() => setIsPickerOpen(false), [])

  const addLabel = (labelId) => {
    if (!appliedLabelIds.includes(labelId)) {
      onSetLabels([...appliedLabelIds, labelId])
    }
    setIsPickerOpen(false)
  }

  const removeLabel = (labelId) => {
    onSetLabels(appliedLabelIds.filter((appliedId) => appliedId !== labelId))
  }

  const createAndAddLabel = async (newLabelFields) => {
    const createdLabel = await onCreateLabel(newLabelFields)
    if (createdLabel) {
      addLabel(createdLabel.id)
      return true
    }
    return false
  }

  return (
    <Card title={t('Conversation actions')} padding="small">
      <div className={styles.section}>
        <div className={styles.sectionHeader}>
          <h4 className={styles.sectionTitle}>{t('Assigned agent')}</h4>
          {assignee.isAssigned && (
            <button type="button" className={styles.textAction} onClick={onUnassign} disabled={isSaving}>
              <UserMinus size={14} aria-hidden="true" />
              {t('Unassign')}
            </button>
          )}
        </div>
        <div className={styles.assigneeBox}>
          {assignee.isAssigned ? (
            <Avatar name={assignee.avatarName} size="small" isOnline={isAssigneeOnline} />
          ) : (
            <span className={styles.unassignedDot} aria-hidden="true" />
          )}
          <span className={assignee.isAssigned ? styles.assigneeName : styles.unassignedText}>{assignee.name}</span>
          {isAssigneeOnline && <span className="visuallyHidden">{t('Online')}</span>}
        </div>
        {!isAssignedToMe && (
          <Button
            variant="secondary"
            size="small"
            isFullWidth
            onClick={onAssignToMe}
            disabled={isSaving}
            trailingIcon={<ArrowRight size={14} aria-hidden="true" />}
          >
            {t('Assign to me')}
          </Button>
        )}
      </div>

      {teams.length > 0 && (
        <div className={styles.section}>
          <h4 className={styles.sectionTitle}>{t('Team')}</h4>
          <Select
            label={t('Team')}
            size="small"
            className={styles.teamSelect}
            options={[{ value: '', label: t('No team') }, ...teams.map(({ id, name }) => ({ value: id, label: name }))]}
            value={conversation.teamId ?? ''}
            onChange={(teamId) => onSetTeam(teamId || null)}
            disabled={isSaving}
          />
        </div>
      )}

      <div className={styles.section}>
        <h4 className={styles.sectionTitle}>{t('Conversation labels')}</h4>
        <div className={styles.labelRow}>
          <div className={styles.pickerAnchor}>
            <button
              type="button"
              className={styles.addLabelButton}
              onClick={() => setIsPickerOpen((isOpen) => !isOpen)}
              aria-expanded={isPickerOpen}
              disabled={isSaving}
            >
              <Plus size={14} aria-hidden="true" />
              {t('Add label')}
            </button>
            {isPickerOpen && (
              <LabelPickerPopover
                allLabels={allLabels}
                appliedLabelIds={appliedLabelIds}
                onPickLabel={addLabel}
                onCreateLabel={createAndAddLabel}
                onClose={closePicker}
              />
            )}
          </div>
          {appliedLabels.map((label) => (
            <LabelChip
              key={label.id}
              name={label.name}
              colorHex={label.colorHex}
              onRemove={() => removeLabel(label.id)}
              isDisabled={isSaving}
            />
          ))}
        </div>
      </div>
    </Card>
  )
}
