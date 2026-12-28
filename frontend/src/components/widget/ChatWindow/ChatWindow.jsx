import { useState } from 'react'
import { AlertTriangle } from 'lucide-react'
import { downloadTranscript } from '../../../utils/chatTranscript.js'
import { ReconnectingBanner } from '../../ui/ReconnectingBanner'
import { Spinner } from '../../ui/Spinner'
import { ChatComposer } from '../ChatComposer'
import { ChatMessageList } from '../ChatMessageList'
import { ChatRatingPrompt } from '../ChatRatingPrompt'
import { ChatWindowHeader } from '../ChatWindowHeader'
import { HelpCenter } from '../HelpCenter'
import { PreChatForm } from '../PreChatForm'
import styles from './ChatWindow.module.css'
import { Trans, useTranslation } from 'react-i18next'

// 370×560 on desktop, full screen on phones. The body depends on the chat phase.
// settings: the business's own look and words (hooks/useWidgetSettings.js, #208).
// The help tab lies over the chat, so a half-written message and the place in the chat are still there afterwards.
export function ChatWindow({ widgetKey, businessName, chat, settings, onMinimize, isFullScreen = false }) {
  const { t } = useTranslation()
  const [helpState, setHelpState] = useState({ isOpen: false, newestMessageId: undefined })
  const [isDownloading, setIsDownloading] = useState(false)
  const isHelpOpen = Boolean(settings.showHelpCenter) && helpState.isOpen
  const newestMessage = chat.messages[chat.messages.length - 1]
  const hasUnread = isHelpOpen && Boolean(newestMessage) && newestMessage.id !== helpState.newestMessageId && newestMessage.senderType !== 'customer'
  const canDownload = chat.phase === 'ready' && chat.messages.length > 0

  const saveTranscript = async () => {
    setIsDownloading(true)
    const messages = await chat.loadAllMessages()
    if (messages) {
      downloadTranscript({ businessName, messages })
    }
    setIsDownloading(false)
  }

  const renderBody = () => {
    if (chat.phase === 'invalid-key' || chat.phase === 'blocked') {
      return (
        <div className={styles.notice}>
          <AlertTriangle size={20} aria-hidden="true" />
          <p>{t(chat.phase === 'blocked' ? 'widget.notAvailable' : 'widget.notSetUp')}</p>
        </div>
      )
    }
    if (chat.phase === 'loading') {
      return (
        <div className={styles.notice}>
          <Spinner />
        </div>
      )
    }
    if (chat.phase === 'pre-chat') {
      return (
        <PreChatForm
          businessName={businessName}
          settings={settings}
          onStart={chat.startChat}
          isStarting={chat.isStarting}
          errorMessage={chat.errorMessage}
        />
      )
    }
    return (
      <>
        <ReconnectingBanner isReconnecting={chat.isReconnecting} />
        <ChatMessageList
          messages={chat.messages}
          isTyping={chat.isTyping}
          businessName={businessName}
          welcomeText={settings.greeting || t('widget.welcome', { businessName })}
        />
        {settings.offlineMessage && (
          <p className={styles.offlineMessage} role="status">
            {settings.offlineMessage}
          </p>
        )}
        {chat.errorMessage && (
          <p className={styles.errorMessage} role="alert">
            {chat.errorMessage}
          </p>
        )}
        {chat.isResolved && !chat.isRated && <ChatRatingPrompt onRate={chat.rateChat} />}
        {chat.isResolved && chat.isRated && (
          <p className={styles.ratingThanks} role="status">
            {t('widget.ratingThanks')}
          </p>
        )}
        <ChatComposer onSend={chat.sendMessage} />
      </>
    )
  }

  return (
    <section className={`${styles.chatWindow} ${isFullScreen ? styles.fullScreen : ''}`} aria-label={t('widget.chatWith', { businessName })}>
      <ChatWindowHeader
        businessName={businessName}
        onMinimize={onMinimize}
        settings={settings}
        activeTab={isHelpOpen ? 'help' : 'chat'}
        onChangeTab={(tab) => setHelpState({ isOpen: tab === 'help', newestMessageId: newestMessage?.id })}
        hasUnread={hasUnread}
        onDownload={canDownload ? saveTranscript : null}
        isDownloading={isDownloading}
      />
      <div className={styles.body}>
        <div className={styles.chatBody} inert={isHelpOpen}>
          {renderBody()}
        </div>
        {isHelpOpen && (
          <div className={styles.helpBody}>
            <HelpCenter widgetKey={widgetKey} />
          </div>
        )}
      </div>
      <p className={styles.poweredBy}>
        <Trans i18nKey="widget.poweredBy" components={{ strong: <strong /> }} />
      </p>
    </section>
  )
}
