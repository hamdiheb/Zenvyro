import { useEffect, useMemo, useRef, useState } from 'react'
import { Gauge, Sparkles, UserRound } from 'lucide-react'
import {
  COPILOT_BYPASS_POLICY_LABELS,
  HAND_BACK_POLICY_LABELS,
  toOptions,
} from '../../../utils/aiSettingsLabels.js'
import { useFocusFirstInvalidField } from '../../../hooks/useFocusFirstInvalidField.js'
import { Card } from '../../ui/Card'
import { CharacterCounter } from '../../ui/CharacterCounter'
import { SelectableCardGroup } from '../../ui/SelectableCard'
import { Select } from '../../ui/Select'
import { TextArea } from '../../ui/TextArea'
import { EscalationRulesEditor, ESCALATION_VALUE_MAXIMUM_LENGTH } from '../EscalationRulesEditor'
import { StickySaveBar } from '../StickySaveBar'
import styles from './AiSettingsForm.module.css'

const GUIDELINES_MAXIMUM_LENGTH = 5000

const MODE_CARDS = [
  {
    value: 'human',
    title: 'Human Copilot',
    icon: UserRound,
    description: 'Your agents write the replies. Zenvyro reviews each one before it is sent.',
  },
  {
    value: 'ai',
    title: 'AI Autopilot',
    icon: Sparkles,
    description: 'The AI answers and hands hard questions to your team. AI replies are coming soon.',
  },
]

const MODEL_TIER_CARDS = [
  { value: 'economy', title: 'Economy', icon: Gauge, description: 'Lowest cost. Best for simple, routine questions.' },
  { value: 'standard', title: 'Standard', icon: Gauge, description: 'A balance of quality and cost. A good fit for most teams.' },
  { value: 'premium', title: 'Premium', icon: Gauge, description: 'Highest quality for nuanced replies. Costs the most.' },
]

const HAND_BACK_OPTIONS = toOptions(HAND_BACK_POLICY_LABELS)
const BYPASS_OPTIONS = toOptions(COPILOT_BYPASS_POLICY_LABELS)

// The API replaces every field at once, so the form edits one object and saves it whole.
const SETTINGS_FIELDS = [
  'brandVoiceGuidelines',
  'aiInstructions',
  'escalationRules',
  'defaultMode',
  'copilotBypassPolicy',
  'modelTier',
  'handBackPolicy',
]

function pickSettingsFields(settings) {
  return Object.fromEntries(SETTINGS_FIELDS.map((fieldName) => [fieldName, settings[fieldName]]))
}

function findSettingsErrors(draft) {
  const fieldErrors = {}
  if (draft.brandVoiceGuidelines.length > GUIDELINES_MAXIMUM_LENGTH) {
    fieldErrors.brandVoiceGuidelines = `Brand voice must be at most ${GUIDELINES_MAXIMUM_LENGTH} characters.`
  }
  if (draft.aiInstructions.length > GUIDELINES_MAXIMUM_LENGTH) {
    fieldErrors.aiInstructions = `AI instructions must be at most ${GUIDELINES_MAXIMUM_LENGTH} characters.`
  }
  draft.escalationRules.forEach((rule, ruleIndex) => {
    const trimmedValue = rule.value.trim()
    if (!trimmedValue) {
      fieldErrors[`escalation-${ruleIndex}`] = 'Enter a keyword.'
    } else if (trimmedValue.length > ESCALATION_VALUE_MAXIMUM_LENGTH) {
      fieldErrors[`escalation-${ruleIndex}`] = `At most ${ESCALATION_VALUE_MAXIMUM_LENGTH} characters.`
    }
  })
  return fieldErrors
}

function SettingsField({ label, hint = '', children }) {
  return (
    <div className={styles.field}>
      <span className={styles.fieldLabel}>{label}</span>
      {children}
      {hint && <p className={styles.fieldHint}>{hint}</p>}
    </div>
  )
}

// The whole AI settings form (DESIGN_GUIDELINES.md §6.6). settings is the saved baseline; onSave(fields) resolves
// with the saved settings, or null when it failed. canEdit is false for agents: everything is shown read-only.
// The page gives the form a new key after a save, so the baseline and the draft start equal again.
export function AiSettingsForm({ settings, canEdit, onSave }) {
  const formReference = useRef(null)
  const baseline = useMemo(() => pickSettingsFields(settings), [settings])
  const [draft, setDraft] = useState(baseline)
  const [fieldErrors, setFieldErrors] = useState({})
  const [failedSubmitCount, setFailedSubmitCount] = useState(0)
  const [isSaving, setIsSaving] = useState(false)
  useFocusFirstInvalidField(formReference, failedSubmitCount)

  const isDirty = JSON.stringify(draft) !== JSON.stringify(baseline)

  // Closing the tab with unsaved changes asks first.
  useEffect(() => {
    if (!isDirty) {
      return undefined
    }
    const warnBeforeLeaving = (event) => event.preventDefault()
    window.addEventListener('beforeunload', warnBeforeLeaving)
    return () => window.removeEventListener('beforeunload', warnBeforeLeaving)
  }, [isDirty])

  const changeField = (fieldName, value) => {
    setDraft((currentDraft) => ({ ...currentDraft, [fieldName]: value }))
    setFieldErrors({})
  }

  const save = async () => {
    const validationErrors = findSettingsErrors(draft)
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors)
      setFailedSubmitCount((count) => count + 1)
      return
    }
    setIsSaving(true)
    await onSave({
      ...draft,
      brandVoiceGuidelines: draft.brandVoiceGuidelines.trim(),
      aiInstructions: draft.aiInstructions.trim(),
      escalationRules: draft.escalationRules.map((rule) => ({ ...rule, value: rule.value.trim() })),
    })
    setIsSaving(false)
  }

  const escalationValueErrors = Object.fromEntries(
    Object.entries(fieldErrors)
      .filter(([errorKey]) => errorKey.startsWith('escalation-'))
      .map(([errorKey, message]) => [Number(errorKey.replace('escalation-', '')), message]),
  )

  return (
    <form ref={formReference} className={styles.form} onSubmit={(event) => event.preventDefault()} noValidate>
      <fieldset className={styles.fieldset} disabled={!canEdit}>
        <Card title="Brand voice" subtitle="How the AI and the review should sound. Plain language is fine.">
          <div className={styles.cardBody}>
            <div>
              <TextArea
                label="Brand voice guidelines"
                rows={5}
                placeholder="Warm, direct and professional. Short sentences. Never use slang."
                value={draft.brandVoiceGuidelines}
                onChange={(event) => changeField('brandVoiceGuidelines', event.target.value)}
                errorMessage={fieldErrors.brandVoiceGuidelines}
              />
              <div className={styles.counter}>
                <CharacterCounter currentLength={draft.brandVoiceGuidelines.length} maximumLength={GUIDELINES_MAXIMUM_LENGTH} />
              </div>
            </div>
            <div>
              <TextArea
                label="AI instructions"
                rows={5}
                placeholder="Always greet the customer by name. Offer a human agent when the topic is a complaint."
                value={draft.aiInstructions}
                onChange={(event) => changeField('aiInstructions', event.target.value)}
                errorMessage={fieldErrors.aiInstructions}
              />
              <div className={styles.counter}>
                <CharacterCounter currentLength={draft.aiInstructions.length} maximumLength={GUIDELINES_MAXIMUM_LENGTH} />
              </div>
            </div>
          </div>
        </Card>

        <Card title="Modes" subtitle="Who answers new conversations, and who may give a conversation back to the AI.">
          <div className={styles.cardBody}>
            <SettingsField label="Default mode for new conversations">
              <SelectableCardGroup
                name="defaultMode"
                label="Default mode for new conversations"
                options={MODE_CARDS}
                value={draft.defaultMode}
                onChange={(value) => changeField('defaultMode', value)}
                disabled={!canEdit}
              />
            </SettingsField>
            <SettingsField label="Who may hand conversations back to the AI">
              <Select
                label="Who may hand conversations back to the AI"
                options={HAND_BACK_OPTIONS}
                value={draft.handBackPolicy}
                onChange={(value) => changeField('handBackPolicy', value)}
              />
            </SettingsField>
          </div>
        </Card>

        <Card title="Copilot review" subtitle="Agents normally send only what the review approved.">
          <SettingsField
            label="Send without review is allowed for"
            hint="Only when the AI review could not run. Every reply sent without review is recorded."
          >
            <Select
              label="Send without review is allowed for"
              options={BYPASS_OPTIONS}
              value={draft.copilotBypassPolicy}
              onChange={(value) => changeField('copilotBypassPolicy', value)}
            />
          </SettingsField>
        </Card>

        <Card title="Escalation rules" subtitle="When the AI should stop and bring in a person. Up to 20 rules.">
          <EscalationRulesEditor
            rules={draft.escalationRules}
            onChange={(rules) => changeField('escalationRules', rules)}
            valueErrors={escalationValueErrors}
            isDisabled={!canEdit}
          />
        </Card>

        <Card title="Model tier" subtitle="How much the AI spends on each answer.">
          <SelectableCardGroup
            name="modelTier"
            label="Model tier"
            options={MODEL_TIER_CARDS}
            value={draft.modelTier}
            onChange={(value) => changeField('modelTier', value)}
            disabled={!canEdit}
            columns={3}
          />
        </Card>
      </fieldset>

      <StickySaveBar
        isVisible={canEdit && isDirty}
        isSaving={isSaving}
        onDiscard={() => {
          setDraft(baseline)
          setFieldErrors({})
        }}
        onSave={save}
      />
    </form>
  )
}
