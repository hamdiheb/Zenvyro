import { useLayoutEffect, useRef, useState } from 'react'
import { Lock, RotateCcw, ShieldCheck, Sparkles, UserRound } from 'lucide-react'
import { Button } from '../../ui/Button'
import { Tabs } from '../../ui/Tabs'
import styles from './ReplyComposer.module.css'

const COMPOSER_TABS = [
  { value: 'reply', label: 'Reply to customer' },
  { value: 'note', label: 'Private note', isDisabled: true, tag: 'Soon' },
]
const MAXIMUM_TEXTAREA_HEIGHT = 200
const MESSAGE_BODY_MAXIMUM_LENGTH = 5000

// Enter submits, Shift+Enter adds a new line. While the conversation is resolved the composer is
// locked and offers "Reopen", matching the backend's 409 rule.
// In Human Copilot the composer sends the text for review, never straight to the customer: the button is
// "Review", and the approved reply goes out from the review panel. initialText seeds an edit (the page
// remounts the composer with a new key); onCancel shows a Cancel button while an earlier draft is being edited.
// In AI Autopilot the AI owns the reply, so the composer gives way to a notice with Take over.
export function ReplyComposer({
  isResolved,
  isAiMode = false,
  initialText = '',
  editingNotice = '',
  onCancel = null,
  onSend,
  onReopen,
  isReopening = false,
  onTakeOver,
  isTakingOver = false,
}) {
  const [draftText, setDraftText] = useState(initialText)
  const [isSending, setIsSending] = useState(false)
  const textAreaReference = useRef(null)

  useLayoutEffect(() => {
    const textArea = textAreaReference.current
    if (!textArea) {
      return
    }
    textArea.style.height = 'auto'
    textArea.style.height = `${Math.min(textArea.scrollHeight, MAXIMUM_TEXTAREA_HEIGHT)}px`
  }, [draftText])

  const trimmedDraft = draftText.trim()
  const canSend = trimmedDraft.length > 0 && !isSending && !isResolved

  const sendDraft = async () => {
    if (!canSend) {
      return
    }
    setIsSending(true)
    const isSent = await onSend(trimmedDraft)
    setIsSending(false)
    if (isSent) {
      setDraftText('')
      textAreaReference.current?.focus()
    }
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      sendDraft()
    }
  }

  if (isResolved) {
    return (
      <div className={styles.lockedComposer}>
        <Lock size={16} aria-hidden="true" />
        <p className={styles.lockedText}>This conversation is resolved. Reopen it to send a message.</p>
        <Button
          size="small"
          variant="secondary"
          leadingIcon={<RotateCcw size={14} aria-hidden="true" />}
          onClick={onReopen}
          isLoading={isReopening}
        >
          Reopen
        </Button>
      </div>
    )
  }

  if (isAiMode) {
    return (
      <div className={styles.aiNotice}>
        <span className={styles.aiNoticeIcon}>
          <Sparkles size={16} aria-hidden="true" />
        </span>
        <p className={styles.lockedText}>The AI is handling this conversation. Take over to write the replies yourself.</p>
        <Button
          size="small"
          leadingIcon={<UserRound size={14} aria-hidden="true" />}
          onClick={onTakeOver}
          isLoading={isTakingOver}
        >
          Take over
        </Button>
      </div>
    )
  }

  return (
    <div className={styles.composer}>
      <Tabs tabs={COMPOSER_TABS} activeValue="reply" onChange={() => {}} label="Composer mode" className={styles.tabs} />
      {editingNotice && <p className={styles.editingNotice}>{editingNotice}</p>}
      <div className={styles.inputArea}>
        <textarea
          ref={textAreaReference}
          className={styles.textArea}
          rows={1}
          placeholder="Write a reply to the customer…"
          value={draftText}
          maxLength={MESSAGE_BODY_MAXIMUM_LENGTH}
          onChange={(event) => setDraftText(event.target.value)}
          onKeyDown={handleKeyDown}
          aria-label="Reply to customer"
          autoFocus={Boolean(initialText)}
        />
        <div className={styles.footer}>
          <span className={styles.hint}>Enter to review · Shift + Enter for a new line</span>
          <span className={styles.footerActions}>
            {onCancel && (
              <Button variant="ghost" size="small" onClick={onCancel} disabled={isSending}>
                Cancel
              </Button>
            )}
            <Button
              size="small"
              onClick={sendDraft}
              disabled={!canSend}
              isLoading={isSending}
              leadingIcon={<ShieldCheck size={14} aria-hidden="true" />}
            >
              Review
            </Button>
          </span>
        </div>
      </div>
    </div>
  )
}
