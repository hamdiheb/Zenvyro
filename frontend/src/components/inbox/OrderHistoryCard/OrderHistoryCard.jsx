import { useEffect, useState } from 'react'
import { PackageSearch } from 'lucide-react'
import { getConversationOrders } from '../../../api/conversationsApi.js'
import { formatEuropeanDate } from '../../../utils/dateFormatting.js'
import { Card } from '../../ui/Card'
import { SkeletonRows } from '../../ui/Skeleton'
import styles from './OrderHistoryCard.module.css'

const MESSAGES = {
  not_connected: 'No shop is connected. Owners and admins can connect one in the widget settings.',
  not_verified: 'Orders show only for customers your website has verified. This customer typed their details.',
  unavailable: 'The shop did not answer. Try again in a moment.',
  ok: 'This customer has no orders yet.',
}

function formatTotal({ amount, currency }) {
  const number = Number(amount)
  if (!Number.isFinite(number) || !currency) {
    return `${amount} ${currency}`.trim()
  }
  return new Intl.NumberFormat('en-GB', { style: 'currency', currency }).format(number)
}

// The shop orders of the conversation's verified customer (#218). Asked for again when another conversation opens.
export function OrderHistoryCard({ conversationId }) {
  const [result, setResult] = useState({ conversationId: null, orders: null, errorMessage: '' })

  useEffect(() => {
    const controller = new AbortController()
    getConversationOrders(conversationId, { signal: controller.signal })
      .then((response) => setResult({ conversationId, orders: response.orders, errorMessage: '' }))
      .catch((error) => {
        if (!controller.signal.aborted) {
          setResult({ conversationId, orders: null, errorMessage: error.message })
        }
      })
    return () => controller.abort()
  }, [conversationId])

  const isCurrent = result.conversationId === conversationId
  let body
  if (!isCurrent) {
    body = <SkeletonRows />
  } else if (result.errorMessage) {
    body = <p className={styles.errorText} role="alert">{result.errorMessage}</p>
  } else if (result.orders.orders.length === 0) {
    body = (
      <div className={styles.placeholder}>
        <PackageSearch size={18} aria-hidden="true" />
        <p>{MESSAGES[result.orders.state] ?? MESSAGES.ok}</p>
      </div>
    )
  } else {
    body = (
      <ul className={styles.list}>
        {result.orders.orders.map((order) => (
          <li key={order.id} className={styles.order}>
            <div className={styles.orderHead}>
              <strong>{order.name}</strong>
              <span className={styles.muted}>{formatEuropeanDate(order.placedAt)}</span>
            </div>
            <p className={styles.line}>
              {order.status === 'cancelled' ? 'Cancelled' : order.fulfillmentStatus === 'fulfilled' ? 'Shipped' : 'Not shipped yet'}
              {order.paymentStatus ? `, payment ${order.paymentStatus.replaceAll('_', ' ')}` : ''}, {formatTotal(order.total)}
            </p>
            <p className={styles.muted}>{order.items.map((item) => `${item.quantity} × ${item.title}`).join(', ')}</p>
            {order.tracking.map((track) => (
              <p key={track.number} className={styles.muted}>
                Tracking {track.company ? `${track.company} ` : ''}
                {track.url ? <a href={track.url} target="_blank" rel="noopener noreferrer">{track.number}</a> : track.number}
              </p>
            ))}
          </li>
        ))}
      </ul>
    )
  }
  return (
    <Card title="Order history" padding="small">
      {body}
    </Card>
  )
}
