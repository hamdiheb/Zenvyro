import { useState } from 'react'
import { AlertTriangle, PenLine, SendHorizontal, ShieldAlert, Sparkles, Trash2 } from 'lucide-react'
import { Button } from '../../ui/Button'
import { SeverityPill } from '../../ui/SeverityPill'
import { Skeleton } from '../../ui/Skeleton'
import { VerdictBadge } from '../VerdictBadge'
import { WordDiff } from '../WordDiff'
import styles from './SuggestedReplyReviewPanel.module.css'

const NO_SUGGESTION_MESSAGE = 'There is no suggested text to send. Edit your reply and review it again.'
const BLOCKING_MESSAGE = 'This reply breaks a business rule and cannot be sent. Edit it and submit it again.'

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
      <section className={styles.panel} aria-label="AI review" aria-busy="true">
        <p className={styles.title}>
          <Sparkles size={16} aria-hidden="true" />
          Reviewing your reply…
        </p>
        <div className={styles.skeletons} role="status">
          <span className="visuallyHidden">Reviewing your reply</span>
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
            Discard
          </Button>
        </div>
      </section>
    )
  }

  if (isFailed) {
    return (
      <section className={styles.panel} aria-label="AI review">
        <p className={`${styles.title} ${styles.failedTitle}`} role="alert">
          <AlertTriangle size={16} aria-hidden="true" />
          The AI review could not run.
        </p>
        <p className={styles.note}>
          Your reply has not been sent. You can edit it and review it again
          {canSendWithoutReview && draft.canSendUnreviewed ? ', or send it as it is.' : '.'}
        </p>
        <blockquote className={styles.original}>{revision?.inputBody}</blockquote>
        <div className={styles.actions}>
          <Button variant="secondary" size="small" leadingIcon={<PenLine size={14} aria-hidden="true" />} onClick={onEdit} disabled={isBusy}>
            Edit
          </Button>
          {canSendWithoutReview && draft.canSendUnreviewed && (
            <Button variant="secondary" size="small" onClick={onSendUnreviewed} isLoading={isBusy}>
              Send without review
            </Button>
          )}
          <Button variant="ghost" size="small" leadingIcon={<Trash2 size={14} aria-hidden="true" />} onClick={onDiscard} disabled={isBusy}>
            Discard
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
    <section className={styles.panel} aria-label="AI review">
      <p className={styles.title}>
        <Sparkles size={16} aria-hidden="true" />
        Zenvyro review
      </p>
      <div className={styles.verdicts}>
        <VerdictBadge category="Grammar" verdict={revision?.verdicts?.grammar} />
        <VerdictBadge category="Policy" verdict={revision?.verdicts?.policy} />
        <VerdictBadge category="Tone" verdict={revision?.verdicts?.tone} />
      </div>

      {revision?.reviewCoverage === 'deterministic_only' && (
        <p className={styles.note}>Only the automatic checks ran. The AI part of the review was not available.</p>
      )}
      {draft.hasCustomerWrittenSinceReview && (
        <p className={styles.warning} role="status">
          <AlertTriangle size={14} aria-hidden="true" />
          The customer wrote again after this review. Read their new message before you send.
        </p>
      )}

      {issues.length > 0 && (
        <ul className={styles.issues} aria-label="Issues found">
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
              {isUnchanged ? 'Your reply, no changes needed' : 'Suggested reply'}
            </p>
            {!isUnchanged && (
              <button
                type="button"
                className={styles.draftToggle}
                aria-expanded={isDraftShown}
                onClick={() => setIsDraftShown((isShown) => !isShown)}
              >
                {isDraftShown ? 'Hide my draft' : 'Show my draft'}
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
          <p className={styles.columnLabel}>Your draft</p>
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
          Approve and send
        </Button>
        <Button variant="secondary" size="small" leadingIcon={<PenLine size={14} aria-hidden="true" />} onClick={onEdit} disabled={isBusy}>
          Edit
        </Button>
        <Button variant="ghost" size="small" leadingIcon={<Trash2 size={14} aria-hidden="true" />} onClick={onDiscard} disabled={isBusy}>
          Discard
        </Button>
      </div>
    </section>
  )
}
