import { useState } from 'react'
import { AlertTriangle, PenLine, SendHorizontal, ShieldAlert, Sparkles, Trash2 } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { Button } from '../../ui/Button'
import { SeverityPill } from '../../ui/SeverityPill'
import { Skeleton } from '../../ui/Skeleton'
import { VerdictBadge } from '../VerdictBadge'
import { WordDiff } from '../WordDiff'
import styles from './SuggestedReplyReviewPanel.module.css'

const NO_SUGGESTION_MESSAGE = t('There is no suggested text to send. Edit your reply and review it again.')
const BLOCKING_MESSAGE = t('This reply breaks a business rule and cannot be sent. Edit it and submit it again.')

// The Human Copilot review above the composer. It has three looks, from the draft's current revision:
//  - queued: a skeleton while the AI reviews;
//  - failed: "The AI review could not run", with Send without review only if the business policy allows it;
//  - completed: verdicts, issues, the suggestion with its edits marked, and the actions. The agent's own text is one
//    click away, so the panel stays short and the customer's message stays in view above it.
// Approve sends the stored suggestion. When it cannot be sent, the reason is shown right above the buttons.
export function SuggestedReplyReviewPanel({
  draft,
  isBusy,
  canSendWithoutReview,
  onApprove,
  onEdit,
  onDiscard,
  onSendUnreviewed,
}) {
  const [isDraftShown, setIsDraftShown] = useState(false)
  const revision = draft.currentRevision
  const isReviewing = draft.status === 'in_review' || revision?.reviewStatus === 'queued'
  const isFailed = draft.status === 'review_failed' || revision?.reviewStatus === 'failed'

  if (isReviewing) {
    return (
      <section className={styles.panel} aria-label={t('AI review')} aria-busy="true">
        <p className={styles.title}>
          <Sparkles size={16} aria-hidden="true" />
          {t('Reviewing your reply…')}
        </p>
        <div className={styles.skeletons} role="status">
          <span className="visuallyHidden">{t('Reviewing your reply')}</span>
          <div className={styles.skeletonBadges}>
            <Skeleton width={120} height={28} shape="block" />
            <Skeleton width={150} height={28} shape="block" />
            <Skeleton width={130} height={28} shape="block" />
          </div>
          <Skeleton height={14} />
          <Skeleton width="70%" height={14} />
        </div>
        <div className={styles.actions}>
          <Button variant="ghost" size="small" leadingIcon={<Trash2 size={14} aria-hidden="true" />} onClick={onDiscard} disabled={isBusy}>
            {t('Discard')}
          </Button>
        </div>
      </section>
    )
  }

  if (isFailed) {
    return (
      <section className={styles.panel} aria-label={t('AI review')}>
        <p className={`${styles.title} ${styles.failedTitle}`} role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          {t('The AI review could not run.')}
        </p>
        <p className={styles.note}>
          {canSendWithoutReview && draft.canSendUnreviewed
            ? t('Your reply has not been sent. You can edit it and review it again, or send it as it is.')
            : t('Your reply has not been sent. You can edit it and review it again.')}
        </p>
        <blockquote className={styles.original}>{revision?.inputBody}</blockquote>
        <div className={styles.actions}>
          <Button variant="secondary" size="small" leadingIcon={<PenLine size={14} aria-hidden="true" />} onClick={onEdit} disabled={isBusy}>
            {t('Edit')}
          </Button>
          {canSendWithoutReview && draft.canSendUnreviewed && (
            <Button variant="secondary" size="small" onClick={onSendUnreviewed} isLoading={isBusy}>
              {t('Send without review')}
            </Button>
          )}
          <Button variant="ghost" size="small" leadingIcon={<Trash2 size={14} aria-hidden="true" />} onClick={onDiscard} disabled={isBusy}>
            {t('Discard')}
          </Button>
        </div>
      </section>
    )
  }

  const issues = revision?.issues || []
  const isUnchanged = revision?.suggestedBody === revision?.inputBody
  const hasSuggestion = Boolean(revision?.suggestedBody)
  const cannotSendMessage = revision?.isBlocking ? BLOCKING_MESSAGE : hasSuggestion ? '' : NO_SUGGESTION_MESSAGE
  return (
    <section className={styles.panel} aria-label={t('AI review')}>
      <p className={styles.title}>
        <Sparkles size={16} aria-hidden="true" />
        {t('Zenvyro review')}
      </p>
      <div className={styles.verdicts}>
        <VerdictBadge category={t('Grammar')} verdict={revision?.verdicts?.grammar} />
        <VerdictBadge category={t('Policy')} verdict={revision?.verdicts?.policy} />
        <VerdictBadge category={t('Tone')} verdict={revision?.verdicts?.tone} />
      </div>

      {revision?.reviewCoverage === 'deterministic_only' && (
        <p className={styles.note}>{t('Only the automatic checks ran. The AI part of the review was not available.')}</p>
      )}
      {draft.hasCustomerWrittenSinceReview && (
        <p className={styles.warning} role="status">
          <AlertTriangle size={14} aria-hidden="true" />
          {t('The customer wrote again after this review. Read their new message before you send.')}
        </p>
      )}

      {issues.length > 0 && (
        <ul className={styles.issues} aria-label={t('Issues found')}>
          {issues.map((issue, issueIndex) => (
            <li key={`${issue.code}-${issueIndex}`} className={styles.issue}>
              <SeverityPill severity={issue.severity} />
              <span>
                {issue.excerpt && <q className={styles.excerpt}>{issue.excerpt}</q>} {issue.reason}
              </span>
            </li>
          ))}
        </ul>
      )}

      {hasSuggestion && (
        <div className={`${styles.column} ${styles.suggestionColumn}`}>
          <div className={styles.columnHeader}>
            <p className={`${styles.columnLabel} ${styles.suggestionLabel}`}>
              <Sparkles size={12} aria-hidden="true" />
              {isUnchanged ? t('Your reply, no changes needed') : t('Suggested reply')}
            </p>
            {!isUnchanged && (
              <button
                type="button"
                className={styles.draftToggle}
                aria-expanded={isDraftShown}
                onClick={() => setIsDraftShown((isShown) => !isShown)}
              >
                {isDraftShown ? t('Hide my draft') : t('Show my draft')}
              </button>
            )}
          </div>
          {isUnchanged ? (
            <p className={styles.originalText}>{revision.suggestedBody}</p>
          ) : (
            <WordDiff originalText={revision.inputBody} suggestedText={revision.suggestedBody} />
          )}
        </div>
      )}
      {(isDraftShown || !hasSuggestion) && !isUnchanged && (
        <div className={styles.column}>
          <p className={styles.columnLabel}>{t('Your draft')}</p>
          <p className={styles.originalText}>{revision?.inputBody}</p>
        </div>
      )}

      <div className={`${styles.actions} ${styles.stickyActions}`}>
        {cannotSendMessage && (
          <p className={styles.blocking} role="alert">
            <ShieldAlert size={16} aria-hidden="true" />
            {cannotSendMessage}
          </p>
        )}
        <Button
          size="small"
          leadingIcon={<SendHorizontal size={14} aria-hidden="true" />}
          onClick={onApprove}
          isLoading={isBusy}
          disabled={!draft.canApprove}
        >
          {t('Approve and send')}
        </Button>
        <Button variant="secondary" size="small" leadingIcon={<PenLine size={14} aria-hidden="true" />} onClick={onEdit} disabled={isBusy}>
          {t('Edit')}
        </Button>
        <Button variant="ghost" size="small" leadingIcon={<Trash2 size={14} aria-hidden="true" />} onClick={onDiscard} disabled={isBusy}>
          {t('Discard')}
        </Button>
      </div>
    </section>
  )
}
