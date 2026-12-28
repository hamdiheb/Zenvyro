import { Link } from 'react-router-dom'
import { Check, ChevronRight, X } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { Card } from '../../ui/Card'
import { IconButton } from '../../ui/IconButton'
import styles from './OnboardingChecklist.module.css'

// steps: [{ key, title, description, to, isDone }] where isDone is true, false or null (unknown).
// A step without `to` has no page yet and is shown as plain text. onDismiss is given only to owners and admins.
export function OnboardingChecklist({ steps, onDismiss = null }) {
  const doneCount = steps.filter((step) => step.isDone === true).length
  return (
    <Card
      title={t('Get started')}
      subtitle={t('{{doneCount}} of {{length}} steps done', { doneCount, length: steps.length })}
      actions={
        onDismiss && (
          <IconButton label={t('Dismiss checklist')} size="small" onClick={onDismiss}>
            <X size={16} aria-hidden="true" />
          </IconButton>
        )
      }
      aria-label={t('Onboarding checklist')}
    >
      <div
        className={styles.progress}
        role="progressbar"
        aria-label={t('Setup progress')}
        aria-valuemin={0}
        aria-valuemax={steps.length}
        aria-valuenow={doneCount}
      >
        <div className={styles.progressFill} style={{ width: `${(doneCount / steps.length) * 100}%` }} />
      </div>
      <ol className={styles.list}>
        {steps.map((step) => {
          /** @type {import('react').ElementType} */
          const StepWrapper = step.to ? Link : 'div'
          return (
          <li key={step.key}>
            <StepWrapper {...(step.to ? { to: step.to } : {})} className={`${styles.step} ${step.to ? styles.stepLink : ''}`}>
              <span className={`${styles.check} ${step.isDone ? styles.checkDone : ''}`} aria-hidden="true">
                {step.isDone && <Check size={14} />}
              </span>
              <span className={styles.text}>
                <span className={`${styles.stepTitle} ${step.isDone ? styles.stepTitleDone : ''}`}>
                  {step.title}
                  {step.isDone && <span className="visuallyHidden"> {' '}{t('(done)')}</span>}
                </span>
                <span className={styles.stepDescription}>{step.description}</span>
              </span>
              {step.to && <ChevronRight size={16} className={styles.chevron} aria-hidden="true" />}
            </StepWrapper>
          </li>
          )
        })}
      </ol>
    </Card>
  )
}
