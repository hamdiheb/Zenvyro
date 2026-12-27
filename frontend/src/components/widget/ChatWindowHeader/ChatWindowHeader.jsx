import { MessageCircle, Minus } from 'lucide-react'
import { Avatar } from '../../ui/Avatar'
import styles from './ChatWindowHeader.module.css'
import { useTranslation } from 'react-i18next'

// Business name, the "Chat" tab ("Help center" is deferred), and what the business says about itself (#208): a green dot only
// while the team can answer, and the reply time only while it is online.
export function ChatWindowHeader({ businessName, onMinimize, settings }) {
  const { t } = useTranslation()
  const isOnline = settings.showOnlineStatus && settings.isOnline
  const statusText = settings.isOnline ? settings.replyTimeText : settings.showOnlineStatus ? t('widget.header.offline') : null
  return (
    <header className={styles.header}>
      <div className={styles.topRow}>
        <span className={styles.tab} aria-current="page">
          <MessageCircle size={14} aria-hidden="true" />
          {t('widget.header.chatTab')}
        </span>
        <button type="button" className={styles.minimizeButton} onClick={onMinimize} aria-label={t('widget.header.minimize')}>
          <Minus size={18} aria-hidden="true" />
        </button>
      </div>
      <div className={styles.identity}>
        <Avatar name={businessName} variant="brand" size="large" isOnline={isOnline} className={styles.businessAvatar} />
        <div>
          <p className={styles.businessName}>{businessName}</p>
          {statusText && <p className={styles.status}>{statusText}</p>}
        </div>
      </div>
    </header>
  )
}
