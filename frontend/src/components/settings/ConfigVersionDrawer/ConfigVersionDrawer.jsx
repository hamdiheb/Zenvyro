import {
  COPILOT_BYPASS_POLICY_LABELS,
  DEFAULT_MODE_LABELS,
  ESCALATION_ACTION_LABELS,
  ESCALATION_CONDITION_LABELS,
  HAND_BACK_POLICY_LABELS,
  MODEL_TIER_LABELS,
} from '../../../utils/aiSettingsLabels.js'
import { formatEuropeanDateTime } from '../../../utils/dateFormatting.js'
import { Drawer } from '../../ui/Drawer'
import { SeverityPill } from '../../ui/SeverityPill'
import styles from './ConfigVersionDrawer.module.css'

function SettingRow({ label, children }) {
  return (
    <div className={styles.row}>
      <dt className={styles.term}>{label}</dt>
      <dd className={styles.definition}>{children}</dd>
    </div>
  )
}

const NOT_SET_TEXT = 'Not set'

// One past configuration version, read only: its settings and its rules exactly as they were saved.
// The snapshot has no timestamps and no knowledge articles (those are not versioned).
export function ConfigVersionDrawer({ version, savedByName, isOpen, onClose }) {
  const settings = version?.snapshot?.settings || {}
  const rules = version?.snapshot?.rules || []
  const escalationRules = settings.escalationRules || []

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={version ? `Version ${version.versionNumber}` : 'Version'}
      description={version ? `Saved by ${savedByName} on ${formatEuropeanDateTime(version.createdAt)}. Read only.` : ''}
    >
      {version && (
        <div className={styles.content}>
          <section aria-labelledby="version-settings-title">
            <h3 id="version-settings-title" className={styles.sectionTitle}>
              Settings
            </h3>
            <dl className={styles.list}>
              <SettingRow label="Brand voice guidelines">{settings.brandVoiceGuidelines || NOT_SET_TEXT}</SettingRow>
              <SettingRow label="AI instructions">{settings.aiInstructions || NOT_SET_TEXT}</SettingRow>
              <SettingRow label="Default mode">{DEFAULT_MODE_LABELS[settings.defaultMode] || settings.defaultMode}</SettingRow>
              <SettingRow label="Hand back to AI">{HAND_BACK_POLICY_LABELS[settings.handBackPolicy] || settings.handBackPolicy}</SettingRow>
              <SettingRow label="Send without review">
                {COPILOT_BYPASS_POLICY_LABELS[settings.copilotBypassPolicy] || settings.copilotBypassPolicy}
              </SettingRow>
              <SettingRow label="Model tier">{MODEL_TIER_LABELS[settings.modelTier] || settings.modelTier}</SettingRow>
              <SettingRow label="Escalation rules">
                {escalationRules.length === 0 ? (
                  'None'
                ) : (
                  <ul className={styles.bullets}>
                    {escalationRules.map((rule, ruleIndex) => (
                      <li key={ruleIndex}>
                        {ESCALATION_CONDITION_LABELS[rule.condition]} “{rule.value}”: {ESCALATION_ACTION_LABELS[rule.action]?.toLowerCase()}
                      </li>
                    ))}
                  </ul>
                )}
              </SettingRow>
            </dl>
          </section>

          <section aria-labelledby="version-rules-title">
            <h3 id="version-rules-title" className={styles.sectionTitle}>
              Business rules ({rules.length})
            </h3>
            {rules.length === 0 && <p className={styles.definition}>No rules in this version.</p>}
            <ul className={styles.ruleList}>
              {rules.map((rule) => (
                <li key={rule.id} className={styles.rule}>
                  <div className={styles.ruleHeader}>
                    <span className={styles.ruleTitle}>{rule.title}</span>
                    <SeverityPill severity={rule.severity} />
                    <span className={rule.isEnabled ? styles.on : styles.off}>{rule.isEnabled ? 'On' : 'Off'}</span>
                  </div>
                  <p className={styles.definition}>{rule.description}</p>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </Drawer>
  )
}
