import { Lock } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { formatMessageTime } from '../../../utils/dateFormatting.js'
import styles from './InternalNote.module.css'

// A note between staff (#221). Never styled like a message bubble, so nobody mistakes it for something the
// customer can read.
export function InternalNote({ note, currentUserId }) {
  const isOwnNote = Boolean(note.authorUserId) && note.authorUserId === currentUserId
  const authorLabel = isOwnNote ? t('You') : note.authorName || t('Deleted account')

  return (
    <div className={styles.note} role="note" aria-label={t('Private note from {{authorLabel}}', { authorLabel })}>
      <p className={styles.heading}>
        <Lock size={12} aria-hidden="true" />
        <span className={styles.tag}>{t('Private note')}</span>
        <span>
          {authorLabel} · <time dateTime={note.createdAt}>{formatMessageTime(note.createdAt)}</time>
        </span>
      </p>
      <p className={styles.body}>{note.body}</p>
    </div>
  )
}
