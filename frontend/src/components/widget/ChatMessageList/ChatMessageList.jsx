import { Fragment, useLayoutEffect, useRef, useState } from 'react'
import { groupMessagesByDay } from '../../../utils/dateFormatting.js'
import { ChatMessageBubble } from '../ChatMessageBubble'
import { TypingIndicator } from '../../ui/TypingIndicator'
import styles from './ChatMessageList.module.css'
import { useTranslation } from 'react-i18next'

// The welcome is the business's first bubble. It is only shown here: it is not a saved message, and the conversation
// starts when the visitor writes (#167).
// Scrolls to the newest message and shows a day label above each day's messages. While the AI or a person writes a
// reply, typing dots sit below the last message.
export function ChatMessageList({ messages, businessName, welcomeText, isTyping = false }) {
  const { t } = useTranslation()
  const scrollAreaReference = useRef(null)
  const newestMessage = messages[messages.length - 1]
  const newestMessageId = newestMessage?.id
  // Only an answer that arrives while the chat is open is read out: not the welcome, the history or the visitor's own words.
  const [openedWithMessageId] = useState(newestMessageId)
  const isNewAnswer = newestMessage && newestMessage.id !== openedWithMessageId && newestMessage.senderType !== 'customer'

  useLayoutEffect(() => {
    const scrollArea = scrollAreaReference.current
    if (scrollArea) {
      scrollArea.scrollTop = scrollArea.scrollHeight
    }
  }, [newestMessageId, isTyping])

  const dayGroups = groupMessagesByDay(messages)

  return (
    <div className={styles.messageList} ref={scrollAreaReference}>
      <p className="visuallyHidden" aria-live="polite">
        {isNewAnswer ? `${businessName}: ${newestMessage.body}` : ''}
      </p>
      <ChatMessageBubble message={{ senderType: 'agent', body: welcomeText }} businessName={businessName} isFirstInGroup />
      {dayGroups.map((dayGroup) => (
        <Fragment key={dayGroup.dayKey}>
          <p className={styles.dayLabel}>{dayGroup.dayLabel}</p>
          {dayGroup.messages.map((message, messageIndex) => {
            const previousMessage = dayGroup.messages[messageIndex - 1]
            const isFirstInGroup = !previousMessage || previousMessage.senderType !== message.senderType
            return (
              <ChatMessageBubble
                key={message.id}
                message={message}
                businessName={businessName}
                isFirstInGroup={isFirstInGroup}
              />
            )
          })}
        </Fragment>
      ))}
      {isTyping && (
        <div className={styles.typingRow}>
          <TypingIndicator label={t('widget.messages.typing', { businessName })} />
        </div>
      )}
    </div>
  )
}
