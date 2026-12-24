import { Fragment, useEffect, useLayoutEffect, useRef } from 'react'
import { MessageCircle } from 'lucide-react'
import { groupMessagesByDay } from '../../../utils/dateFormatting.js'
import { Button } from '../../ui/Button'
import { EmptyState } from '../../ui/EmptyState'
import { Spinner } from '../../ui/Spinner'
import { TypingIndicator } from '../../ui/TypingIndicator'
import { DaySeparator } from '../DaySeparator'
import { EscalatedBanner } from '../EscalatedBanner'
import { MessageBubble } from '../MessageBubble'
import { ReplyComposer } from '../ReplyComposer'
import { SuggestedReplyReviewPanel } from '../SuggestedReplyReviewPanel'
import { ThreadHeader } from '../ThreadHeader'
import styles from './ConversationThreadPane.module.css'

const NEAR_BOTTOM_PIXELS = 120

// The middle inbox pane: header, the message list grouped by day, and the reply composer.
export function ConversationThreadPane({
  conversation,
  messages,
  isAiTyping = false,
  isLoadingMessages,
  hasOlderMessages,
  isLoadingOlderMessages,
  onLoadOlderMessages,
  messagesErrorMessage,
  currentUserId,
  copilot,
  canSendWithoutReview,
  onStatusChange,
  onEscalate,
  isUpdatingStatus,
  onBack,
  onToggleDetails,
  isDetailsOpen,
  modeControls,
  onTakeOver,
  isChangingMode,
}) {
  const scrollAreaReference = useRef(null)
  const isNearBottomReference = useRef(true)
  const newestMessageId = messages[messages.length - 1]?.id

  // Follow new messages only when the agent is already reading the bottom of the thread.
  useLayoutEffect(() => {
    const scrollArea = scrollAreaReference.current
    if (scrollArea && isNearBottomReference.current) {
      scrollArea.scrollTop = scrollArea.scrollHeight
    }
  }, [newestMessageId, isAiTyping])

  useEffect(() => {
    isNearBottomReference.current = true
  }, [conversation.id])

  // The review panel and a growing reply make this area shorter: keep the newest message in view, because the agent
  // needs it to judge the reply.
  useEffect(() => {
    const scrollArea = scrollAreaReference.current
    if (!scrollArea || !('ResizeObserver' in window)) {
      return undefined
    }
    const sizeObserver = new ResizeObserver(() => {
      if (isNearBottomReference.current) {
        scrollArea.scrollTop = scrollArea.scrollHeight
      }
    })
    sizeObserver.observe(scrollArea)
    return () => sizeObserver.disconnect()
  }, [])

  const trackScrollPosition = () => {
    const scrollArea = scrollAreaReference.current
    isNearBottomReference.current =
      scrollArea.scrollHeight - scrollArea.scrollTop - scrollArea.clientHeight < NEAR_BOTTOM_PIXELS
  }

  const dayGroups = groupMessagesByDay(messages)

  // The review panel replaces the composer while a draft is open. Edit brings the composer back with the
  // suggestion (or, when there is none, the agent's own text) as the starting point.
  const showReviewPanel = Boolean(copilot.draft) && !copilot.isEditing
  const draftRevision = copilot.draft?.currentRevision
  const editSeedText = draftRevision?.suggestedBody || draftRevision?.inputBody || ''

  return (
    <section className={styles.threadPane} aria-label="Conversation">
      <ThreadHeader
        conversation={conversation}
        onStatusChange={onStatusChange}
        onEscalate={onEscalate}
        isUpdatingStatus={isUpdatingStatus}
        onBack={onBack}
        onToggleDetails={onToggleDetails}
        isDetailsOpen={isDetailsOpen}
        modeControls={modeControls}
      />

      {conversation.status === 'escalated' && (
        <EscalatedBanner escalatedAt={conversation.escalatedAt} escalationReason={conversation.escalationReason} />
      )}

      <div className={styles.messageArea} ref={scrollAreaReference} tabIndex={0} role="region" aria-label="Messages" onScroll={trackScrollPosition}>
        {isLoadingMessages && (
          <div className={styles.centered}>
            <Spinner />
          </div>
        )}
        {!isLoadingMessages && messagesErrorMessage && (
          <p className={styles.errorMessage} role="alert">
            {messagesErrorMessage}
          </p>
        )}
        {!isLoadingMessages && hasOlderMessages && (
          <div className={styles.loadOlder}>
            <Button variant="ghost" size="small" onClick={onLoadOlderMessages} isLoading={isLoadingOlderMessages}>
              Load earlier messages
            </Button>
          </div>
        )}
        {!isLoadingMessages && !messagesErrorMessage && messages.length === 0 && (
          <EmptyState icon={<MessageCircle size={24} />} title="No messages yet" description="Say hello to start the conversation." />
        )}
        {dayGroups.map((dayGroup) => (
          <Fragment key={dayGroup.dayKey}>
            <DaySeparator label={dayGroup.dayLabel} />
            {dayGroup.messages.map((message) => (
              <MessageBubble
                key={message.id}
                message={message}
                customerName={conversation.customerName}
                currentUserId={currentUserId}
              />
            ))}
          </Fragment>
        ))}
        {isAiTyping && (
          <div className={styles.aiTypingRow}>
            <TypingIndicator label="Zenvyro AI is writing a reply" showLabel />
          </div>
        )}
      </div>

      {showReviewPanel ? (
        <div className={styles.reviewArea}>
          <SuggestedReplyReviewPanel
            key={copilot.draft.currentRevisionId}
            draft={copilot.draft}
            isBusy={copilot.isWorking}
            canSendWithoutReview={canSendWithoutReview}
            onApprove={copilot.approve}
            onEdit={copilot.startEditing}
            onDiscard={copilot.discard}
            onSendUnreviewed={copilot.sendUnreviewed}
          />
        </div>
      ) : (
        <ReplyComposer
          // A new key remounts the composer, so Edit can seed it with the suggestion.
          key={`${conversation.id}-${copilot.isEditing ? copilot.draft?.currentRevisionId : 'new'}`}
          isResolved={conversation.status === 'resolved'}
          isAiMode={conversation.mode === 'ai'}
          initialText={copilot.isEditing ? editSeedText : ''}
          editingNotice={copilot.isEditing ? 'Editing your reply. Review it again to send a new version for approval.' : ''}
          onCancel={copilot.isEditing ? copilot.stopEditing : null}
          onTakeOver={onTakeOver}
          isTakingOver={isChangingMode}
          onSend={copilot.submitForReview}
          onReopen={() => onStatusChange('open')}
          isReopening={isUpdatingStatus}
        />
      )}
    </section>
  )
}
