import { t } from '../i18n/staffTexts.js'
import {
  COPILOT_BYPASS_POLICY_LABELS,
  DEFAULT_MODE_LABELS,
  ESCALATION_ACTION_LABELS,
  ESCALATION_CONDITION_LABELS,
  HAND_BACK_POLICY_LABELS,
  MODEL_TIER_LABELS,
} from './aiSettingsLabels.js'

// What changed between two configuration versions (#234), as plain text pairs the page can show.

export function describeEscalationRule(rule) {
  return `${ESCALATION_CONDITION_LABELS[rule.condition]} “${rule.value}”: ${ESCALATION_ACTION_LABELS[rule.action]?.toLowerCase()}`
}

const describeWith = (labels) => (value) => labels[value] ?? value
const describeText = (value) => value

const SEVERITY_LABELS = { low: t('Low'), medium: t('Medium'), high: t('High'), critical: t('Critical') }

const SETTING_FIELDS = [
  { key: 'brandVoiceGuidelines', label: t('Brand voice guidelines'), describe: describeText, isLongText: true },
  { key: 'aiInstructions', label: t('AI instructions'), describe: describeText, isLongText: true },
  { key: 'defaultMode', label: t('Default mode'), describe: describeWith(DEFAULT_MODE_LABELS) },
  { key: 'handBackPolicy', label: t('Hand back to AI'), describe: describeWith(HAND_BACK_POLICY_LABELS) },
  { key: 'copilotBypassPolicy', label: t('Send without review'), describe: describeWith(COPILOT_BYPASS_POLICY_LABELS) },
  { key: 'modelTier', label: t('Model tier'), describe: describeWith(MODEL_TIER_LABELS) },
  { key: 'escalationRules', label: t('Escalation rules'), describe: (rules) => rules.map(describeEscalationRule).join('\n') },
]

const RULE_FIELDS = [
  { key: 'title', label: t('Title'), describe: describeText, isLongText: true },
  { key: 'description', label: t('Description'), describe: describeText, isLongText: true },
  { key: 'severity', label: t('Severity'), describe: describeWith(SEVERITY_LABELS) },
  { key: 'isEnabled', label: t('Status'), describe: (value) => (value ? t('On') : t('Off')) },
]

// A field that one of the two does not have is skipped: old versions were saved before some settings existed.
function compareFields(fields, older, newer) {
  return fields
    .filter(({ key }) => older[key] !== undefined && newer[key] !== undefined)
    .map(({ key, label, describe, isLongText = false }) => ({
      key,
      label,
      isLongText,
      oldText: describe(older[key]),
      newText: describe(newer[key]),
    }))
    .filter(({ oldText, newText }) => oldText !== newText)
}

// { settingChanges: [change], ruleChanges: [{ id, title, type: 'added' | 'removed' | 'changed', changes }] }.
// Rules are matched by id, so a renamed rule is a change and not a new one.
export function compareConfigSnapshots(olderSnapshot, newerSnapshot) {
  const olderRules = new Map(olderSnapshot.rules.map((rule) => [rule.id, rule]))
  const newerRuleIds = new Set(newerSnapshot.rules.map((rule) => rule.id))
  const ruleChanges = []
  for (const rule of newerSnapshot.rules) {
    const olderRule = olderRules.get(rule.id)
    if (!olderRule) {
      ruleChanges.push({ id: rule.id, title: rule.title, type: 'added', changes: [], description: rule.description })
      continue
    }
    const changes = compareFields(RULE_FIELDS, olderRule, rule)
    if (changes.length > 0) {
      ruleChanges.push({ id: rule.id, title: rule.title, type: 'changed', changes, description: '' })
    }
  }
  for (const rule of olderSnapshot.rules) {
    if (!newerRuleIds.has(rule.id)) {
      ruleChanges.push({ id: rule.id, title: rule.title, type: 'removed', changes: [], description: rule.description })
    }
  }
  return { settingChanges: compareFields(SETTING_FIELDS, olderSnapshot.settings, newerSnapshot.settings), ruleChanges }
}
