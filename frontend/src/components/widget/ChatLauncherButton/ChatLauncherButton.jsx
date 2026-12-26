import { MessageCircle, X } from 'lucide-react'
import styles from './ChatLauncherButton.module.css'

// The 56px round button at the bottom-right that opens and closes the chat window.
// text: the business's words next to the button while the chat is closed (#208). isOnLeft puts them on its right.
export function ChatLauncherButton({ isOpen, onToggle, hasUnread = false, text = null, isOnLeft = false }) {
  const hasText = Boolean(text) && !isOpen
  return (
    <button
      type="button"
      className={`${styles.launcher} ${isOpen ? styles.open : ''} ${hasText ? styles.withText : ''} ${hasText && isOnLeft ? styles.textAfter : ''}`}
      onClick={onToggle}
      aria-label={isOpen ? 'Close chat' : text ? `Open chat: ${text}` : 'Open chat'}
      aria-expanded={isOpen}
    >
      {hasText && <span className={styles.text}>{text}</span>}
      <span className={styles.iconLayer} aria-hidden="true">
        {isOpen ? <X size={26} /> : <MessageCircle size={26} />}
      </span>
      {hasUnread && !isOpen && <span className={styles.unreadDot} aria-hidden="true" />}
    </button>
  )
}
