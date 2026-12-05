import { Link } from 'react-router-dom'
import { Card } from '../../ui/Card'
import styles from './ConversationCountCards.module.css'

// cards: [{ key, label, to, count: { count, isCapped } | null }]. A null count (request failed) shows "-".
// Each card links to the inbox filtered the same way. No "change since yesterday": that needs the analytics endpoint.
export function ConversationCountCards({ cards }) {
  return (
    <ul className={styles.grid}>
      {cards.map((card) => (
        <li key={card.key}>
          <Link to={card.to} className={styles.link}>
            <Card className={styles.card}>
              <p className={styles.label}>{card.label}</p>
              <p className={styles.value}>{card.count ? `${card.count.count}${card.count.isCapped ? '+' : ''}` : '-'}</p>
            </Card>
          </Link>
        </li>
      ))}
    </ul>
  )
}
