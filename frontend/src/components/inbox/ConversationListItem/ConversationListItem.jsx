import { CornerUpLeft, Frown, MessageSquare, Sparkles } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { Avatar } from '../../ui/Avatar'
import { CountryFlag } from '../../ui/CountryFlag'
import { ModeBadge } from '../../ui/ModeBadge'
import { RelativeTime } from '../../ui/RelativeTime'
import { StatusPill } from '../../ui/StatusPill'
import styles from './ConversationListItem.module.css'

const UNREAD_MAXIMUM_SHOWN = 99
const DEFAULT_CHANNEL = 'web_widget'
const CHANNEL_LABELS = { email: t('Email'), whatsapp: 'WhatsApp' }

// The preview line starts with an icon when the newest message came from the business side,
// so agents can see at a glance which conversations are waiting on the customer.
function LastMessagePreview({ lastMessage }) {
  if (!lastMessage) {
    return <span className={`${styles.preview} ${styles.previewEmpty}`}>{t('No messages yet')}</span>
  }
  const isAiReply = lastMessage.senderType === 'ai'
  const isTeamReply = lastMessage.senderType === 'agent'
  return (
    <span className={styles.preview}>
      {isAiReply && <Sparkles size={12} aria-label={t('AI replied:')} className={styles.previewIcon} />}
      {isTeamReply && <CornerUpLeft size={12} aria-label={t('You replied:')} className={styles.previewIcon} />}
      <span className={styles.previewText}>{lastMessage.preview}</span>
    </span>
  )
}

// One inbox row: name, flag and time, then the last message. A third line appears only when there is something to
// notice: a channel other than the website chat, a status other than open, an unhappy customer, or a conversation the AI
// is handling.
export function ConversationListItem({ conversation, unreadCount = 0, isSelected, onSelect }) {
  const isOtherChannel = Boolean(conversation.channel) && conversation.channel !== DEFAULT_CHANNEL
  const hasStatusToNotice = conversation.status !== 'open'
  const isAiMode = conversation.mode === 'ai'
  const isUnhappy = conversation.sentiment === 'negative' && conversation.status !== 'resolved'

  return (
    <li>
      <button
        type="button"
        className={`${styles.item} ${isSelected ? styles.selected : ''} ${unreadCount > 0 ? styles.unread : ''}`}
        onClick={() => onSelect(conversation.id)}
        aria-current={isSelected ? 'true' : undefined}
      >
        <Avatar name={conversation.customerName} />
        <span className={styles.content}>
          <span className={styles.topRow}>
            <span className={styles.nameRow}>
              <span className={styles.customerName}>{conversation.customerName || t('Website visitor')}</span>
              <CountryFlag
                flagImageUrl={conversation.origin?.flagImageUrl}
                countryCode={conversation.origin?.countryCode}
                countryName={conversation.origin?.countryName}
              />
            </span>
            <RelativeTime className={styles.time} timestamp={conversation.lastMessageAt || conversation.createdAt} />
          </span>
          <span className={styles.previewRow}>
            <LastMessagePreview lastMessage={conversation.lastMessage} />
            {unreadCount > 0 && (
              <span className={styles.unreadCount}>
                {unreadCount > UNREAD_MAXIMUM_SHOWN ? `${UNREAD_MAXIMUM_SHOWN}+` : unreadCount}
                <span className="visuallyHidden"> {' '}{t('unread')}</span>
              </span>
            )}
          </span>
          {(isOtherChannel || hasStatusToNotice || isAiMode || isUnhappy) && (
            <span className={styles.badges}>
              {hasStatusToNotice && <StatusPill status={conversation.status} />}
              {isAiMode && <ModeBadge mode={conversation.mode} />}
              {isUnhappy && (
                <span className={styles.unhappyTag}>
                  <Frown size={12} aria-hidden="true" />
                  {t('Unhappy')}
                </span>
              )}
              {isOtherChannel && (
                <span className={styles.channelTag}>
                  <MessageSquare size={12} aria-hidden="true" />
                  {CHANNEL_LABELS[conversation.channel] || conversation.channel}
                </span>
              )}
            </span>
          )}
        </span>
      </button>
    </li>
  )
}
