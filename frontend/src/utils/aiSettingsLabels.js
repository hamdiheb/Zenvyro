import { t } from '../i18n/staffTexts.js'

// Plain-language names for the AI settings values the API stores (backend/src/modules/businessConfig/businessConfigValues.js).
export const DEFAULT_MODE_LABELS = { ai: t('AI Autopilot'), human: t('Human Copilot') }
export const HAND_BACK_POLICY_LABELS = { all_staff: t('Any staff member'), managers_only: t('Owners and admins only') }
export const COPILOT_BYPASS_POLICY_LABELS = { not_allowed: t('Nobody'), managers_only: t('Owners and admins'), all_staff: t('All staff') }
export const MODEL_TIER_LABELS = { economy: t('Economy'), standard: t('Standard'), premium: t('Premium') }
export const ESCALATION_CONDITION_LABELS = { keyword: t('Message contains a keyword'), sentiment: t('Customer sentiment is') }
export const ESCALATION_ACTION_LABELS = { switch_to_human: t('Switch to a person'), escalate_conversation: t('Escalate the conversation') }
export const SENTIMENT_VALUES = ['positive', 'neutral', 'negative']

export function toOptions(labels) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }))
}
