import { useEffect, useState } from 'react'
import { useSearchParams } from 'react-router-dom'
import { ChatLauncherButton } from '../components/widget/ChatLauncherButton'
import { ChatWindow } from '../components/widget/ChatWindow'
import { useWidgetChat } from '../hooks/useWidgetChat.js'
import { readHostIdentity } from '../utils/widgetIdentity.js'
import { useWidgetSettings } from '../hooks/useWidgetSettings.js'
import { buildBrandStyle } from '../utils/brandColor.js'
import {
  HOST_IDENTITY_MESSAGE_TYPE,
  HOST_VIEWPORT_MESSAGE_TYPE,
  isEmbedded,
  makePageTransparent,
  reportWidgetState,
  WIDGET_READY_MESSAGE_TYPE,
} from './embedMessages.js'
import styles from './WidgetPage.module.css'

const COMPACT_LAYOUT_MAXIMUM_WIDTH = 480
// An older copy of the loader never answers with an identity: after this the chat goes on without one.
const IDENTITY_WAIT_MILLISECONDS = 1500

function isOwnViewportCompact() {
  return window.innerWidth <= COMPACT_LAYOUT_MAXIMUM_WIDTH
}

// The page inside the widget iframe: /widget?key=wk_…&name=Business. The name from the embed code is
// only a fallback until the widget session returns the business's own name. The iframe keeps the host
// site's CSS out. The open state is sent to the parent page, which sizes the iframe to fit.
// The iframe is always narrow, so when embedded the host page decides the phone layout.
function WidgetChatPage({ hostIdentity }) {
  const [searchParameters] = useSearchParams()
  const widgetKey = searchParameters.get('key') || ''
  const embedBusinessName = searchParameters.get('name') || ''
  const [isOpen, setIsOpen] = useState(searchParameters.get('open') === '1')
  const [hasUnread, setHasUnread] = useState(false)
  const [isCompactLayout, setIsCompactLayout] = useState(() => !isEmbedded && isOwnViewportCompact())
  const chat = useWidgetChat(widgetKey, hostIdentity ?? null, { isIdentityPending: hostIdentity === undefined })
  const { settings, refreshSettings } = useWidgetSettings(widgetKey)
  const isOnLeft = settings.position === 'left'
  const hasLauncherText = Boolean(settings.launcherText)
  const businessName = chat.sessionBusinessName || embedBusinessName || 'Support'
  const newestMessage = chat.messages[chat.messages.length - 1]

  useEffect(makePageTransparent, [])

  useEffect(() => {
    if (!isEmbedded) {
      const updateFromOwnViewport = () => setIsCompactLayout(isOwnViewportCompact())
      window.addEventListener('resize', updateFromOwnViewport)
      return () => window.removeEventListener('resize', updateFromOwnViewport)
    }
    const handleHostMessage = (messageEvent) => {
      if (messageEvent.source === window.parent && messageEvent.data?.type === HOST_VIEWPORT_MESSAGE_TYPE) {
        setIsCompactLayout(Boolean(messageEvent.data.isCompactLayout))
      }
    }
    window.addEventListener('message', handleHostMessage)
    window.parent.postMessage({ type: WIDGET_READY_MESSAGE_TYPE }, '*')
    return () => window.removeEventListener('message', handleHostMessage)
  }, [])

  useEffect(
    () => reportWidgetState({ isOpen, position: settings.position, hasLauncherText }),
    [isOpen, settings.position, hasLauncherText],
  )

  // A new reply from the business while the window is closed shows a dot on the launcher.
  useEffect(() => {
    if (!isOpen && newestMessage && newestMessage.senderType !== 'customer') {
      const unreadTimeoutId = setTimeout(() => setHasUnread(true), 0)
      return () => clearTimeout(unreadTimeoutId)
    }
    return undefined
  }, [newestMessage, isOpen])

  const toggleOpen = () => {
    if (!isOpen) {
      // Whether the team is online may have changed since the page loaded.
      refreshSettings()
    }
    setIsOpen((wasOpen) => !wasOpen)
    setHasUnread(false)
  }

  return (
    <div
      className={`${styles.widgetFrame} ${isOpen ? styles.isOpen : ''} ${isCompactLayout ? styles.compact : ''} ${isOnLeft ? styles.onLeft : ''}`}
      style={buildBrandStyle(settings.brandColor) ?? undefined}
    >
      {isOpen && (
        <div className={styles.windowSlot}>
          <ChatWindow
            widgetKey={widgetKey}
            businessName={businessName}
            chat={chat}
            settings={settings}
            onMinimize={toggleOpen}
            isFullScreen={isCompactLayout}
          />
        </div>
      )}
      <div className={styles.launcherSlot}>
        <ChatLauncherButton
          isOpen={isOpen}
          onToggle={toggleOpen}
          hasUnread={hasUnread}
          text={settings.launcherText}
          isOnLeft={isOnLeft}
        />
      </div>
    </div>
  )
}

// Who the host website says is signed in (#217): undefined until the page has answered, then null or { userId, userHash,
// name, email }. The chat below is keyed by the customer id, so a chat never carries over from one customer to another.
export function WidgetPage() {
  const [hostIdentity, setHostIdentity] = useState(isEmbedded ? undefined : null)
  useEffect(() => {
    if (!isEmbedded) {
      return undefined
    }
    const handleHostMessage = (messageEvent) => {
      if (messageEvent.source === window.parent && messageEvent.data?.type === HOST_IDENTITY_MESSAGE_TYPE) {
        setHostIdentity(readHostIdentity(messageEvent.data.identity))
      }
    }
    window.addEventListener('message', handleHostMessage)
    const identityTimeoutId = setTimeout(
      () => setHostIdentity((current) => (current === undefined ? null : current)),
      IDENTITY_WAIT_MILLISECONDS,
    )
    return () => {
      clearTimeout(identityTimeoutId)
      window.removeEventListener('message', handleHostMessage)
    }
  }, [])
  const identityKey = hostIdentity === undefined ? 'waiting' : `user:${hostIdentity?.userId ?? ''}`
  return <WidgetChatPage key={identityKey} hostIdentity={hostIdentity} />
}
