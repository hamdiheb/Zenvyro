import { useState } from 'react'
import { RotateCcw } from 'lucide-react'
import {
  COPILOT_BYPASS_POLICY_LABELS,
  DEFAULT_MODE_LABELS,
  HAND_BACK_POLICY_LABELS,
  MODEL_TIER_LABELS,
} from '../../../utils/aiSettingsLabels.js'
import { describeEscalationRule } from '../../../utils/configVersionDiff.js'
import { formatEuropeanDateTime } from '../../../utils/dateFormatting.js'
import { Button } from '../../ui/Button'
import { Drawer } from '../../ui/Drawer'
import { Select } from '../../ui/Select'
import { SeverityPill } from '../../ui/SeverityPill'
import { ConfigVersionChanges } from './ConfigVersionChanges.jsx'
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
function VersionContent({ version }) {
  const settings = version.snapshot.settings
  const rules = version.snapshot.rules
  const escalationRules = settings.escalationRules || []

  return (
    <>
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
                    {describeEscalationRule(rule)}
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
    </>
  )
}

// One version, or what changed between it and another one (#234). The older of the two always comes first, whichever
// one is open. onRestore is null for people who may not restore and for the version in use.
export function ConfigVersionDrawer({ version, versions, savedByName, isOpen, onClose, onRestore }) {
  const [compareWithId, setCompareWithId] = useState('')
  if (!version) {
    return null
  }
  const otherVersions = versions.filter((candidate) => candidate.id !== version.id)
  const compareWith = otherVersions.find((candidate) => candidate.id === compareWithId)
  const isOlder = compareWith && version.versionNumber < compareWith.versionNumber

  return (
    <Drawer
      isOpen={isOpen}
      onClose={onClose}
      title={`Version ${version.versionNumber}`}
      description={`Saved by ${savedByName} on ${formatEuropeanDateTime(version.createdAt)}.${version.isActive ? ' This version is in use.' : ''}`}
      footer={
        onRestore && (
          <Button leadingIcon={<RotateCcw size={16} aria-hidden="true" />} onClick={onRestore}>
            Restore this version
          </Button>
        )
      }
    >
      <div className={styles.content}>
        {otherVersions.length > 0 && (
          <Select
            label="Compare with"
            value={compareWithId}
            onChange={setCompareWithId}
            options={[
              { value: '', label: 'Show this version' },
              ...otherVersions.map((candidate) => ({
                value: candidate.id,
                label: `Compare with version ${candidate.versionNumber}${candidate.isActive ? ' (in use)' : ''}`,
              })),
            ]}
          />
        )}
        {compareWith ? (
          <ConfigVersionChanges olderVersion={isOlder ? version : compareWith} newerVersion={isOlder ? compareWith : version} />
        ) : (
          <VersionContent version={version} />
        )}
      </div>
    </Drawer>
  )
}
