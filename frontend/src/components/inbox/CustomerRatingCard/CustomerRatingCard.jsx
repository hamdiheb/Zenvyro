import { Star } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { formatEuropeanDateTime } from '../../../utils/dateFormatting.js'
import { Card } from '../../ui/Card'
import styles from './CustomerRatingCard.module.css'

const STARS = [1, 2, 3, 4, 5]

// The customer's latest rating of this conversation, with their comment (#216). Nothing until they rate.
export function CustomerRatingCard({ score, comment, ratedAt }) {
  if (!score) {
    return null
  }
  return (
    <Card title={t('Customer rating')} padding="small">
      <p className={styles.score}>
        <span className={styles.stars} aria-hidden="true">
          {STARS.map((star) => (
            <Star key={star} size={16} className={star <= score ? styles.isFilled : ''} />
          ))}
        </span>
        {t('{{score}} of 5', { score })}
      </p>
      {comment && <p className={styles.comment}>{comment}</p>}
      <time className={styles.time} dateTime={ratedAt}>
        {formatEuropeanDateTime(ratedAt)}
      </time>
    </Card>
  )
}
