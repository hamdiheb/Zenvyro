import { useState } from 'react'
import { History } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { describeConversationEvent } from '../../../utils/conversationEventSentences.js'
import { formatActivityTime } from '../../../utils/dateFormatting.js'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Skeleton } from '../../ui/Skeleton'
import styles from './ConversationActivityCard.module.css'

// The audit trail in plain sentences, newest first: "Ada took over · 14:05", "Status: escalated to open".
// onLoadEarlier: adds the next older page; it rejects when that fails.
/** @param {{ events: any[], isLoading: boolean, errorMessage: string, nameFor: (userId: string) => string, hasEarlier?: boolean, isLoadingEarlier?: boolean, onLoadEarlier?: () => void }} props */
export function ConversationActivityCard({
  events,
  isLoading,
  errorMessage,
  nameFor,
  hasEarlier = false,
  isLoadingEarlier = false,
  onLoadEarlier,
}) {
  const [hasEarlierFailed, setHasEarlierFailed] = useState(false)
  const newestFirstEvents = [...events].reverse()

  const loadEarlier = async () => {
    setHasEarlierFailed(false)
    try {
      await onLoadEarlier()
    } catch {
      setHasEarlierFailed(true)
    }
  }

  return (
    <Card title={t('Activity')} padding="small">
      {isLoading && (
        <div className={styles.loading} role="status">
          <span className="visuallyHidden">{t('Loading activity')}</span>
          <Skeleton height={12} />
          <Skeleton width="70%" height={12} />
        </div>
      )}
      {!isLoading && errorMessage && <p className={styles.empty}>{t('Activity could not be loaded.')}</p>}
      {!isLoading && !errorMessage && newestFirstEvents.length === 0 && (
        <p className={styles.empty}>
          <History size={16} aria-hidden="true" />
          {t('Nothing has happened yet. Takeovers, status changes and approved replies will appear here.')}
        </p>
      )}
      {newestFirstEvents.length > 0 && (
        <ol className={styles.timeline}>
          {newestFirstEvents.map((event) => (
            <li key={event.id} className={styles.item}>
              <p className={styles.sentence}>{describeConversationEvent(event, nameFor)}</p>
              <time className={styles.time} dateTime={event.createdAt}>
                {formatActivityTime(event.createdAt)}
              </time>
            </li>
          ))}
        </ol>
      )}
      {hasEarlier && (
        <div className={styles.earlier}>
          {hasEarlierFailed && (
            <p className={styles.empty} role="alert">
              {t('Earlier activity could not be loaded.')}
            </p>
          )}
          <Button variant="secondary" size="small" onClick={loadEarlier} isLoading={isLoadingEarlier}>
            {t('Show earlier activity')}
          </Button>
        </div>
      )}
    </Card>
  )
}
