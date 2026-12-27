import { Link } from 'react-router-dom'
import { Card } from '../../ui/Card'
import styles from './ConversationCountCards.module.css'

// cards: [{ key, label, to, count: number | null }]. A null count (request failed) shows "-".
// Each card links to the inbox filtered the same way. rating: the average customer rating (#216), shown once there is one. No "change since yesterday": that needs the analytics endpoint.
export function ConversationCountCards({ cards, rating = null }) {
  return (
    <ul className={styles.grid}>
      {cards.map((card) => (
        <li key={card.key}>
          <Link to={card.to} className={styles.link}>
            <Card className={styles.card}>
              <p className={styles.label}>{card.label}</p>
              <p className={styles.value}>{card.count ?? '-'}</p>
            </Card>
          </Link>
        </li>
      ))}
      {rating?.ratingCount > 0 && (
        <li>
          <Card>
            <p className={styles.label}>Customer rating, last {rating.days} days</p>
            <p className={styles.value}>
              {rating.averageScore}{' '}
              <span className={styles.scale}>
                of 5, {rating.ratingCount === 1 ? '1 rating' : `${rating.ratingCount} ratings`}
              </span>
            </p>
          </Card>
        </li>
      )}
    </ul>
  )
}
