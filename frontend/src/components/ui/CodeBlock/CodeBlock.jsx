import { useEffect, useState } from 'react'
import { Check, Copy } from 'lucide-react'
import styles from './CodeBlock.module.css'
import { t } from '../../../i18n/staffTexts.js'

const COPIED_FEEDBACK_MILLISECONDS = 2000

// A dark code box with a Copy button (embed snippet, invitation links).
export function CodeBlock({ code, label = t('Code'), isWrapped = false }) {
  const [isCopied, setIsCopied] = useState(false)

  useEffect(() => {
    if (!isCopied) {
      return undefined
    }
    const resetTimer = setTimeout(() => setIsCopied(false), COPIED_FEEDBACK_MILLISECONDS)
    return () => clearTimeout(resetTimer)
  }, [isCopied])

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(code)
      setIsCopied(true)
    } catch {
      // Clipboard access can be blocked; the text stays selectable as a fallback.
    }
  }

  return (
    <figure className={styles.codeBlock}>
      <figcaption className={styles.header}>
        <span className={styles.label}>{label}</span>
        <button type="button" className={styles.copyButton} onClick={copyCode}>
          {isCopied ? <Check size={14} aria-hidden="true" /> : <Copy size={14} aria-hidden="true" />}
          <span aria-live="polite">{isCopied ? t('Copied') : t('Copy')}</span>
        </button>
      </figcaption>
      {/* Focusable, so the keyboard can scroll it. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <pre tabIndex={0} className={`${styles.pre} ${isWrapped ? styles.wrapped : ''}`}>
        <code>{code}</code>
      </pre>
    </figure>
  )
}
