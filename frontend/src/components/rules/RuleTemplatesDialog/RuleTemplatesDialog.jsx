import { t } from '../../../i18n/staffTexts.js'
import { RULE_TEMPLATES } from '../../../utils/ruleTemplates.js'
import { Dialog } from '../../ui/Dialog'
import { SeverityPill } from '../../ui/SeverityPill'
import styles from './RuleTemplatesDialog.module.css'

// Choose a starter rule (#241). onSelect(template) opens the rule form with its texts. usedTitles: rules that exist already.
/** @param {{ isOpen: boolean, onClose: () => void, onSelect: (template: any) => void, usedTitles?: string[] }} props */
export function RuleTemplatesDialog({ isOpen, onClose, onSelect, usedTitles = [] }) {
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      size="medium"
      title={t('Start from a template')}
      description={t('Choose one, change it to your own policy, then save it.')}
    >
      <ul className={styles.list}>
        {RULE_TEMPLATES.map((template) => {
          const isUsed = usedTitles.includes(template.title)
          return (
            <li key={template.key}>
              <button type="button" className={styles.template} onClick={() => onSelect(template)} disabled={isUsed}>
                <span className={styles.header}>
                  <span className={styles.title}>{template.title}</span>
                  {isUsed ? <span className={styles.used}>{t('Already added')}</span> : <SeverityPill severity={template.severity} />}
                </span>
                <span className={styles.description}>{template.description}</span>
              </button>
            </li>
          )
        })}
      </ul>
    </Dialog>
  )
}
