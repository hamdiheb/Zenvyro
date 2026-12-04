import { Plus, Trash2 } from 'lucide-react'
import {
  ESCALATION_ACTION_LABELS,
  ESCALATION_CONDITION_LABELS,
  SENTIMENT_VALUES,
  toOptions,
} from '../../../utils/aiSettingsLabels.js'
import { Button } from '../../ui/Button'
import { IconButton } from '../../ui/IconButton'
import { Select } from '../../ui/Select'
import { TextInput } from '../../ui/TextInput'
import styles from './EscalationRulesEditor.module.css'

export const ESCALATION_RULES_MAXIMUM = 20
export const ESCALATION_VALUE_MAXIMUM_LENGTH = 200

const CONDITION_OPTIONS = toOptions(ESCALATION_CONDITION_LABELS)
const ACTION_OPTIONS = toOptions(ESCALATION_ACTION_LABELS)
const SENTIMENT_OPTIONS = SENTIMENT_VALUES.map((sentiment) => ({ value: sentiment, label: sentiment[0].toUpperCase() + sentiment.slice(1) }))

// A list builder for the AI's escalation rules (at most 20). Each row is { condition, value, action }:
// a keyword rule has free text, a sentiment rule picks positive, neutral or negative.
// valueErrors is { [rowIndex]: message }.
export function EscalationRulesEditor({ rules, onChange, valueErrors = {}, isDisabled = false }) {
  const changeRule = (ruleIndex, changes) =>
    onChange(rules.map((rule, index) => (index === ruleIndex ? { ...rule, ...changes } : rule)))

  const changeCondition = (ruleIndex, condition) =>
    changeRule(ruleIndex, { condition, value: condition === 'sentiment' ? 'negative' : '' })

  const addRule = () => onChange([...rules, { condition: 'keyword', value: '', action: 'escalate_conversation' }])

  return (
    <div className={styles.editor}>
      {rules.length === 0 && <p className={styles.empty}>No escalation rules. The AI hands over only when it is unsure.</p>}
      <ul className={styles.list}>
        {rules.map((rule, ruleIndex) => (
          <li key={ruleIndex} className={styles.row}>
            <Select
              label={`Rule ${ruleIndex + 1} condition`}
              options={CONDITION_OPTIONS}
              value={rule.condition}
              onChange={(condition) => changeCondition(ruleIndex, condition)}
              disabled={isDisabled}
            />
            {rule.condition === 'sentiment' ? (
              <Select
                label={`Rule ${ruleIndex + 1} sentiment`}
                options={SENTIMENT_OPTIONS}
                value={rule.value}
                onChange={(value) => changeRule(ruleIndex, { value })}
                disabled={isDisabled}
              />
            ) : (
              <TextInput
                label={`Rule ${ruleIndex + 1} keyword`}
                className={styles.valueField}
                placeholder="refund"
                value={rule.value}
                maxLength={ESCALATION_VALUE_MAXIMUM_LENGTH}
                onChange={(event) => changeRule(ruleIndex, { value: event.target.value })}
                errorMessage={valueErrors[ruleIndex]}
                disabled={isDisabled}
              />
            )}
            <Select
              label={`Rule ${ruleIndex + 1} action`}
              options={ACTION_OPTIONS}
              value={rule.action}
              onChange={(action) => changeRule(ruleIndex, { action })}
              disabled={isDisabled}
            />
            {!isDisabled && (
              <IconButton label={`Remove escalation rule ${ruleIndex + 1}`} onClick={() => onChange(rules.filter((_rule, index) => index !== ruleIndex))}>
                <Trash2 size={16} aria-hidden="true" />
              </IconButton>
            )}
          </li>
        ))}
      </ul>
      {!isDisabled && (
        <Button
          variant="secondary"
          size="small"
          leadingIcon={<Plus size={14} aria-hidden="true" />}
          onClick={addRule}
          disabled={rules.length >= ESCALATION_RULES_MAXIMUM}
        >
          Add escalation rule
        </Button>
      )}
      {rules.length >= ESCALATION_RULES_MAXIMUM && <p className={styles.empty}>You reached the limit of {ESCALATION_RULES_MAXIMUM} rules.</p>}
    </div>
  )
}
