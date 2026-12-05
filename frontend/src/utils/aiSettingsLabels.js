// Plain-language names for the AI settings values the API stores (backend/src/utils/businessConfigValues.js).
export const DEFAULT_MODE_LABELS = { ai: 'AI Autopilot', human: 'Human Copilot' }
export const HAND_BACK_POLICY_LABELS = { all_staff: 'Any staff member', managers_only: 'Owners and admins only' }
export const COPILOT_BYPASS_POLICY_LABELS = { not_allowed: 'Nobody', managers_only: 'Owners and admins', all_staff: 'All staff' }
export const MODEL_TIER_LABELS = { economy: 'Economy', standard: 'Standard', premium: 'Premium' }
export const ESCALATION_CONDITION_LABELS = { keyword: 'Message contains a keyword', sentiment: 'Customer sentiment is' }
export const ESCALATION_ACTION_LABELS = { switch_to_human: 'Switch to a person', escalate_conversation: 'Escalate the conversation' }
export const SENTIMENT_VALUES = ['positive', 'neutral', 'negative']

export function toOptions(labels) {
  return Object.entries(labels).map(([value, label]) => ({ value, label }))
}
