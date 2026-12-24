import { useLayoutEffect, useRef, useState } from 'react'
import { Lock, RotateCcw, ShieldCheck, Sparkles, UserRound } from 'lucide-react'
import { Button } from '../../ui/Button'
import { Tabs } from '../../ui/Tabs'
import styles from './ReplyComposer.module.css'

const REPLY_TAB = 'reply'
const NOTE_TAB = 'note'
const COMPOSER_TABS = [
  { value: REPLY_TAB, label: 'Reply to customer' },
  { value: NOTE_TAB, label: 'Private note' },
]
const MAXIMUM_TEXTAREA_HEIGHT = 200
const BODY_MAXIMUM_LENGTH = 5000

// The text box of both tabs: grows with its text. Enter submits, Shift+Enter adds a new line.
// onSubmit(text) resolves to true when the text was accepted.
function ComposerEditor({
  text,
  onTextChange,
  onSubmit,
  label,
  placeholder,
  hint = '',
  keyboardHint,
  submitLabel,
  submitIcon,
  onCancel = null,
  autoFocus = false,
  className = '',
}) {
  const [isSending, setIsSending] = useState(false)
  const textAreaReference = useRef(null)

  useLayoutEffect(() => {
    const textArea = textAreaReference.current
    textArea.style.height = 'auto'
    textArea.style.height = `${Math.min(textArea.scrollHeight, MAXIMUM_TEXTAREA_HEIGHT)}px`
  }, [text])

  const trimmedText = text.trim()
  const canSend = trimmedText.length > 0 && !isSending

  const submit = async () => {
    if (!canSend) {
      return
    }
    setIsSending(true)
    const isAccepted = await onSubmit(trimmedText)
    setIsSending(false)
    if (isAccepted) {
      textAreaReference.current?.focus()
    }
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  return (
    <div className={`${styles.inputArea} ${className}`}>
      <textarea
        ref={textAreaReference}
        className={styles.textArea}
        rows={1}
        placeholder={placeholder}
        value={text}
        maxLength={BODY_MAXIMUM_LENGTH}
        onChange={(event) => onTextChange(event.target.value)}
        onKeyDown={handleKeyDown}
        aria-label={label}
        autoFocus={autoFocus}
      />
      <div className={styles.footer}>
        <span className={styles.hint}>
          {hint}
          <span className={styles.keyboardHint}>
            {hint && ' · '}
            {keyboardHint}
          </span>
        </span>
        <span className={styles.footerActions}>
          {onCancel && (
            <Button variant="ghost" size="small" onClick={onCancel} disabled={isSending}>
              Cancel
            </Button>
          )}
          <Button size="small" onClick={submit} disabled={!canSend} isLoading={isSending} leadingIcon={submitIcon}>
            {submitLabel}
          </Button>
        </span>
      </div>
    </div>
  )
}

// Two tabs. "Reply to customer": while the conversation is resolved it is locked and offers "Reopen", matching the
// backend's 409 rule. In Human Copilot it sends the text for review, never straight to the customer: the button is
// "Review", and the approved reply goes out from the review panel. initialText seeds an edit (the page remounts the
// composer with a new key); onCancel shows a Cancel button while an earlier draft is being edited. In AI Autopilot the
// AI owns the reply, so the tab gives way to a notice with Take over.
// "Private note" (#221): a note for colleagues. It works in every mode and status. onAddNote(text) resolves to true
// when the note was saved.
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
  noteText,
  onNoteTextChange,
  onAddNote,
}) {
  const [activeTab, setActiveTab] = useState(REPLY_TAB)
  const [replyText, setReplyText] = useState(initialText)

  const sendReply = async (text) => {
    const isSent = await onSend(text)
    if (isSent) {
      setReplyText('')
    }
    return isSent
  }

  const renderReplyTab = () => {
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
      <>
        {editingNotice && <p className={styles.editingNotice}>{editingNotice}</p>}
        <ComposerEditor
          text={replyText}
          onTextChange={setReplyText}
          onSubmit={sendReply}
          label="Reply to customer"
          placeholder="Write a reply to the customer…"
          keyboardHint="Enter to review · Shift + Enter for a new line"
          submitLabel="Review"
          submitIcon={<ShieldCheck size={14} aria-hidden="true" />}
          onCancel={onCancel}
          autoFocus={Boolean(initialText)}
        />
      </>
    )
  }

  return (
    <div className={styles.composer}>
      <Tabs tabs={COMPOSER_TABS} activeValue={activeTab} onChange={setActiveTab} label="Composer mode" className={styles.tabs} />
      {activeTab === NOTE_TAB ? (
        <ComposerEditor
          // Its own key, so React never reuses the reply's text box for the note.
          key={NOTE_TAB}
          className={styles.noteInputArea}
          text={noteText}
          onTextChange={onNoteTextChange}
          onSubmit={onAddNote}
          label="Private note"
          placeholder="Write a note for your team…"
          hint="Only your team sees this"
          keyboardHint="Enter to save"
          submitLabel="Add note"
          submitIcon={<Lock size={14} aria-hidden="true" />}
          autoFocus
        />
      ) : (
        renderReplyTab()
      )}
    </div>
  )
}
