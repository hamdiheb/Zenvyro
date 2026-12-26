import { WifiOff } from 'lucide-react'
import styles from './ReconnectingBanner.module.css'

// Shown while the live connection is away (#193), in the inbox and in the widget. The status element is always in
// the page, so screen readers announce the text when it appears.
export function ReconnectingBanner({ isReconnecting }) {
  return (
    <div role="status">
      {isReconnecting && (
        <p className={styles.banner}>
          <WifiOff size={14} aria-hidden="true" className={styles.icon} />
          Reconnecting... New messages will appear when you are back online.
        </p>
      )}
    </div>
  )
}
