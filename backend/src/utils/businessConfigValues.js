// The allowed values and limits for business configuration (#40). Validators and services both read these.
export const RULE_SEVERITIES = ['low', 'medium', 'high', 'critical']
export const DEFAULT_RULE_SEVERITY = 'medium'
export const RULE_TITLE_MAXIMUM_LENGTH = 200
export const RULE_DESCRIPTION_MAXIMUM_LENGTH = 2000

export const AI_DEFAULT_MODES = ['ai', 'human']
export const COPILOT_BYPASS_POLICIES = ['not_allowed', 'managers_only', 'all_staff']
// Q8 (#43): who may hand a conversation back to the AI. Any staff member may always take one over.
export const HAND_BACK_POLICIES = ['all_staff', 'managers_only']
export const MODEL_TIERS = ['economy', 'standard', 'premium']
export const AI_TEXT_SETTING_MAXIMUM_LENGTH = 5000

// An escalation rule is { condition, value, action }. A keyword rule matches text; a sentiment rule matches
// the sentiment values stored on conversations.
export const ESCALATION_CONDITIONS = ['keyword', 'sentiment']
export const ESCALATION_ACTIONS = ['switch_to_human', 'escalate_conversation']
export const ESCALATION_SENTIMENT_VALUES = ['positive', 'neutral', 'negative']
export const ESCALATION_RULES_MAXIMUM_COUNT = 20
export const ESCALATION_VALUE_MAXIMUM_LENGTH = 200

export const ARTICLE_TITLE_MAXIMUM_LENGTH = 200
export const ARTICLE_BODY_MAXIMUM_LENGTH = 20000
export const ARTICLE_TAGS_MAXIMUM_COUNT = 20
export const ARTICLE_TAG_MAXIMUM_LENGTH = 50
export const ARTICLE_LANGUAGE_PATTERN = /^[a-z]{2}$/
export const DEFAULT_ARTICLE_LANGUAGE = 'en'
export const ARTICLE_SEARCH_MAXIMUM_LENGTH = 200

// What a business gets before it saves any settings. Matches the column defaults of business_ai_settings.
export const DEFAULT_AI_SETTINGS = {
  brandVoiceGuidelines: '',
  aiInstructions: '',
  escalationRules: [],
  defaultMode: 'human',
  copilotBypassPolicy: 'not_allowed',
  modelTier: 'standard',
  handBackPolicy: 'all_staff',
}
