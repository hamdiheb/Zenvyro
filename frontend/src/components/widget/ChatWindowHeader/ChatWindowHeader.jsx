import { CircleHelp, Download, MessageCircle, Minus } from 'lucide-react'
import { Avatar } from '../../ui/Avatar'
import styles from './ChatWindowHeader.module.css'
import { useTranslation } from 'react-i18next'

// Business name, the tabs, and what the business says about itself (#208): a green dot only while the team can answer, and
// the reply time only while it is online. The Help tab shows when the business switched it on (#228); without it "Chat"
// is only a title. onDownload is null until there is a chat to download.
/** @param {{ businessName: string, onMinimize: () => void, settings: Record<string, any>, activeTab?: string, onChangeTab?: (tab: string) => void, hasUnread?: boolean, onDownload?: (() => void) | null, isDownloading?: boolean }} props */
export function ChatWindowHeader({ businessName, onMinimize, settings, activeTab = 'chat', onChangeTab, hasUnread = false, onDownload = null, isDownloading = false }) {
  const { t } = useTranslation()
  const isOnline = settings.showOnlineStatus && settings.isOnline
  const statusText = settings.isOnline ? settings.replyTimeText : settings.showOnlineStatus ? t('widget.header.offline') : null

  const renderTab = (tab, label, icon) => (
    <button
      type="button"
      className={`${styles.tab} ${styles.tabButton} ${activeTab === tab ? '' : styles.inactiveTab}`}
      aria-current={activeTab === tab ? 'page' : undefined}
      onClick={() => onChangeTab(tab)}
    >
      {icon}
      {label}
      {tab === 'chat' && hasUnread && (
        <span className={styles.unreadDot}>
          <span className="visuallyHidden">{t('widget.header.newMessage')}</span>
        </span>
      )}
    </button>
  )

  return (
    <header className={styles.header}>
      <div className={styles.topRow}>
        {settings.showHelpCenter ? (
          <nav className={styles.tabs} aria-label={businessName}>
            {renderTab('chat', t('widget.header.chatTab'), <MessageCircle size={14} aria-hidden="true" />)}
            {renderTab('help', t('widget.header.helpTab'), <CircleHelp size={14} aria-hidden="true" />)}
          </nav>
        ) : (
          <span className={styles.tab} aria-current="page">
            <MessageCircle size={14} aria-hidden="true" />
            {t('widget.header.chatTab')}
          </span>
        )}
        <div className={styles.actions}>
          {onDownload && (
            <button
              type="button"
              className={styles.headerButton}
              onClick={onDownload}
              disabled={isDownloading}
              aria-label={t('widget.header.download')}
              title={t('widget.header.download')}
            >
              <Download size={16} aria-hidden="true" />
            </button>
          )}
          <button type="button" className={styles.headerButton} onClick={onMinimize} aria-label={t('widget.header.minimize')}>
            <Minus size={18} aria-hidden="true" />
          </button>
        </div>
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
