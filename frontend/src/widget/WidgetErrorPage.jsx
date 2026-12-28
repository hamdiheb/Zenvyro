import { useEffect } from 'react'
import { RotateCw } from 'lucide-react'
import { useReloadAfterPageLoadError } from '../routing/useReloadAfterPageLoadError.js'
import { makePageTransparent, reportWidgetState } from './embedMessages.js'
import styles from './WidgetErrorPage.module.css'

// The chat stopped working inside someone's website (#195). Telling the host page that the chat is closed gives the
// visitor the website back; what stays is a button in the launcher's place that starts the chat again. The
// conversation is on the server, so nothing is lost.
export function WidgetErrorPage() {
  useReloadAfterPageLoadError()
  useEffect(() => {
    makePageTransparent()
    reportWidgetState({ isOpen: false })
  }, [])

  return (
    <button
      type="button"
      className={styles.restart}
      onClick={() => window.location.reload()}
      aria-label="The chat stopped working. Start it again"
      title="The chat stopped working. Click to start it again."
    >
      <RotateCw size={24} aria-hidden="true" />
    </button>
  )
}
