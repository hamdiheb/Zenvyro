import { useMemo } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { compareConfigSnapshots } from '../../../utils/configVersionDiff.js'
import { WordDiff } from '../../inbox/WordDiff'
import styles from './ConfigVersionDrawer.module.css'

const RULE_CHANGE_LABELS = { added: t('Added'), removed: t('Removed'), changed: t('Changed') }

function ChangeRow({ change }) {
  return (
    <div className={styles.row}>
      <dt className={styles.term}>{change.label}</dt>
      <dd className={styles.definition}>
        {change.isLongText ? (
          <WordDiff originalText={change.oldText} suggestedText={change.newText} isCaseSensitive />
        ) : (
          <>
            <del className={styles.oldValue}>{change.oldText || t('None')}</del>
            <ins className={styles.newValue}>{change.newText || t('None')}</ins>
          </>
        )}
      </dd>
    </div>
  )
}

// What changed from the older version to the newer one (#234). Only the differences are listed.
export function ConfigVersionChanges({ olderVersion, newerVersion }) {
  const { settingChanges, ruleChanges } = useMemo(
    () => compareConfigSnapshots(olderVersion.snapshot, newerVersion.snapshot),
    [olderVersion, newerVersion],
  )

  return (
    <>
      <p className={styles.compareTitle}>
        {t('Changes from version {{versionNumber}} to version {{versionNumber2}}', { versionNumber: olderVersion.versionNumber, versionNumber2: newerVersion.versionNumber })}
      </p>
      {settingChanges.length === 0 && ruleChanges.length === 0 && (
        <p className={styles.definition}>{t('Nothing is different: both versions have the same settings and rules.')}</p>
      )}
      {settingChanges.length > 0 && (
        <section aria-labelledby="changed-settings-title">
          <h3 id="changed-settings-title" className={styles.sectionTitle}>
            {t('Settings')}
          </h3>
          <dl className={styles.list}>
            {settingChanges.map((change) => (
              <ChangeRow key={change.key} change={change} />
            ))}
          </dl>
        </section>
      )}
      {ruleChanges.length > 0 && (
        <section aria-labelledby="changed-rules-title">
          <h3 id="changed-rules-title" className={styles.sectionTitle}>
            {t('Business rules')}
          </h3>
          <ul className={styles.ruleList}>
            {ruleChanges.map((ruleChange) => (
              <li key={ruleChange.id} className={styles.rule}>
                <div className={styles.ruleHeader}>
                  <span className={styles.ruleTitle}>{ruleChange.title}</span>
                  <span className={styles[ruleChange.type]}>{RULE_CHANGE_LABELS[ruleChange.type]}</span>
                </div>
                {ruleChange.description && <p className={styles.definition}>{ruleChange.description}</p>}
                {ruleChange.changes.length > 0 && (
                  <dl className={styles.list}>
                    {ruleChange.changes.map((change) => (
                      <ChangeRow key={change.key} change={change} />
                    ))}
                  </dl>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
