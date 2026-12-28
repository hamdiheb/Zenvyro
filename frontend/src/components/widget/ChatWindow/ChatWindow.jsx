import { AlertTriangle } from 'lucide-react'
import { ReconnectingBanner } from '../../ui/ReconnectingBanner'
import { Spinner } from '../../ui/Spinner'
import { ChatComposer } from '../ChatComposer'
import { ChatMessageList } from '../ChatMessageList'
import { ChatRatingPrompt } from '../ChatRatingPrompt'
import { ChatWindowHeader } from '../ChatWindowHeader'
import { PreChatForm } from '../PreChatForm'
import styles from './ChatWindow.module.css'
import { Trans, useTranslation } from 'react-i18next'

// 370×560 on desktop, full screen on phones. The body depends on the chat phase.
// settings: the business's own look and words (hooks/useWidgetSettings.js, #208).
export function ChatWindow({ businessName, chat, settings, onMinimize, isFullScreen = false }) {
  const { t } = useTranslation()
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
          isAiTyping={chat.isAiTyping}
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
      <ChatWindowHeader businessName={businessName} onMinimize={onMinimize} settings={settings} />
      {renderBody()}
      <p className={styles.poweredBy}>
        <Trans i18nKey="widget.poweredBy" components={{ strong: <strong /> }} />
      </p>
    </section>
  )
}
