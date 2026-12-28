import { useId, useLayoutEffect, useRef, useState } from 'react'
import { Lock, RotateCcw, ShieldCheck, Sparkles, UserRound } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { Button } from '../../ui/Button'
import { Tabs } from '../../ui/Tabs'
import { findShortcutAtCaret, insertCannedResponse, matchCannedResponses } from '../../../utils/cannedResponseShortcuts.js'
import { CannedResponseMenu } from '../CannedResponseMenu'
import { buildCannedResponseOptionId } from '../CannedResponseMenu/CannedResponseMenu.jsx'
import styles from './ReplyComposer.module.css'

const REPLY_TAB = 'reply'
const NOTE_TAB = 'note'
const COMPOSER_TABS = [
  { value: REPLY_TAB, label: t('Reply to customer') },
  { value: NOTE_TAB, label: t('Private note') },
]
const MAXIMUM_TEXTAREA_HEIGHT = 200
const BODY_MAXIMUM_LENGTH = 5000
const NO_CANNED_RESPONSES = []

// The text box of both tabs: grows with its text. Enter submits, Shift+Enter adds a new line.
// onSubmit(text) resolves to true when the text was accepted.
// With cannedResponses, "/" opens a menu of them (#222). Choosing one only fills the text box, so the reply still goes
// through review. While the menu is open, Enter chooses instead of submitting.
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
  cannedResponses = NO_CANNED_RESPONSES,
}) {
  const [isSending, setIsSending] = useState(false)
  const [caretPosition, setCaretPosition] = useState(0)
  const [activeOptionIndex, setActiveOptionIndex] = useState(0)
  const [isMenuDismissed, setIsMenuDismissed] = useState(false)
  const textAreaReference = useRef(null)
  const caretAfterInsertReference = useRef(null)
  const menuId = useId()

  const typedShortcut = isMenuDismissed ? null : findShortcutAtCaret(text, caretPosition)
  const menuOptions = typedShortcut ? matchCannedResponses(cannedResponses, typedShortcut.query) : NO_CANNED_RESPONSES
  const isMenuOpen = menuOptions.length > 0
  const activeOption = menuOptions[Math.min(activeOptionIndex, menuOptions.length - 1)]

  useLayoutEffect(() => {
    const textArea = textAreaReference.current
    textArea.style.height = 'auto'
    textArea.style.height = `${Math.min(textArea.scrollHeight, MAXIMUM_TEXTAREA_HEIGHT)}px`
    if (caretAfterInsertReference.current !== null) {
      textArea.setSelectionRange(caretAfterInsertReference.current, caretAfterInsertReference.current)
      caretAfterInsertReference.current = null
    }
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

  const handleChange = (event) => {
    onTextChange(event.target.value)
    setCaretPosition(event.currentTarget.selectionStart)
    setActiveOptionIndex(0)
    setIsMenuDismissed(false)
  }

  const chooseCannedResponse = (cannedResponse) => {
    const inserted = insertCannedResponse(text, { start: typedShortcut.start, caretPosition, body: cannedResponse.body })
    caretAfterInsertReference.current = inserted.caretPosition
    onTextChange(inserted.text)
    setCaretPosition(inserted.caretPosition)
    // The inserted text may itself end in something like "/help".
    setIsMenuDismissed(true)
  }

  // Returns true when the key was for the menu.
  const handleMenuKey = (event) => {
    const activeIndex = menuOptions.indexOf(activeOption)
    if (event.key === 'ArrowDown') {
      setActiveOptionIndex((activeIndex + 1) % menuOptions.length)
    } else if (event.key === 'ArrowUp') {
      setActiveOptionIndex((activeIndex - 1 + menuOptions.length) % menuOptions.length)
    } else if ((event.key === 'Enter' || event.key === 'Tab') && !event.shiftKey) {
      chooseCannedResponse(activeOption)
    } else if (event.key === 'Escape') {
      setIsMenuDismissed(true)
    } else {
      return false
    }
    event.preventDefault()
    return true
  }

  const handleKeyDown = (event) => {
    if (isMenuOpen && !event.nativeEvent.isComposing && handleMenuKey(event)) {
      return
    }
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      submit()
    }
  }

  return (
    <div className={`${styles.inputArea} ${className}`}>
      {isMenuOpen && (
        <CannedResponseMenu
          menuId={menuId}
          options={menuOptions}
          activeIndex={menuOptions.indexOf(activeOption)}
          onSelect={chooseCannedResponse}
          onActiveIndexChange={setActiveOptionIndex}
        />
      )}
      <textarea
        ref={textAreaReference}
        className={styles.textArea}
        rows={1}
        placeholder={placeholder}
        value={text}
        maxLength={BODY_MAXIMUM_LENGTH}
        onChange={handleChange}
        onSelect={(event) => setCaretPosition(event.currentTarget.selectionStart)}
        onBlur={() => setIsMenuDismissed(true)}
        onKeyDown={handleKeyDown}
        aria-label={label}
        aria-autocomplete={cannedResponses.length > 0 ? 'list' : undefined}
        aria-controls={isMenuOpen ? menuId : undefined}
        aria-activedescendant={isMenuOpen ? buildCannedResponseOptionId(menuId, activeOption.id) : undefined}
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
              {t('Cancel')}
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
  onTyping,
  onReopen,
  isReopening = false,
  onTakeOver,
  isTakingOver = false,
  noteText,
  onNoteTextChange,
  onAddNote,
  cannedResponses,
}) {
  const [activeTab, setActiveTab] = useState(REPLY_TAB)
  const [replyText, setReplyText] = useState(initialText)

  // onTyping(text): the visitor sees that someone writes (#232). Not for notes, which are private.
  const changeReply = (text) => {
    setReplyText(text)
    onTyping?.(text)
  }

  const sendReply = async (text) => {
    const isSent = await onSend(text)
    if (isSent) {
      changeReply('')
    }
    return isSent
  }

  const renderReplyTab = () => {
    if (isResolved) {
      return (
        <div className={styles.lockedComposer}>
          <Lock size={16} aria-hidden="true" />
          <p className={styles.lockedText}>{t('This conversation is resolved. Reopen it to send a message.')}</p>
          <Button
            size="small"
            variant="secondary"
            leadingIcon={<RotateCcw size={14} aria-hidden="true" />}
            onClick={onReopen}
            isLoading={isReopening}
          >
            {t('Reopen')}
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
          <p className={styles.lockedText}>{t('The AI is handling this conversation. Take over to write the replies yourself.')}</p>
          <Button
            size="small"
            leadingIcon={<UserRound size={14} aria-hidden="true" />}
            onClick={onTakeOver}
            isLoading={isTakingOver}
          >
            {t('Take over')}
          </Button>
        </div>
      )
    }
    return (
      <>
        {editingNotice && <p className={styles.editingNotice}>{editingNotice}</p>}
        <ComposerEditor
          text={replyText}
          onTextChange={changeReply}
          onSubmit={sendReply}
          label={t('Reply to customer')}
          placeholder={cannedResponses?.length > 0 ? t('Write a reply, or / for a canned response…') : t('Write a reply to the customer…')}
          keyboardHint={t('Enter to review · Shift + Enter for a new line')}
          submitLabel={t('Review')}
          submitIcon={<ShieldCheck size={14} aria-hidden="true" />}
          onCancel={onCancel}
          autoFocus={Boolean(initialText)}
          cannedResponses={cannedResponses}
        />
      </>
    )
  }

  return (
    <div className={styles.composer}>
      <Tabs tabs={COMPOSER_TABS} activeValue={activeTab} onChange={setActiveTab} label={t('Composer mode')} className={styles.tabs} />
      {activeTab === NOTE_TAB ? (
        <ComposerEditor
          // Its own key, so React never reuses the reply's text box for the note.
          key={NOTE_TAB}
          className={styles.noteInputArea}
          text={noteText}
          onTextChange={onNoteTextChange}
          onSubmit={onAddNote}
          label={t('Private note')}
          placeholder={t('Write a note for your team…')}
          hint={t('Only your team sees this')}
          keyboardHint={t('Enter to save')}
          submitLabel={t('Add note')}
          submitIcon={<Lock size={14} aria-hidden="true" />}
          autoFocus
        />
      ) : (
        renderReplyTab()
      )}
    </div>
  )
}
