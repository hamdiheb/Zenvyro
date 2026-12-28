import { useCallback, useEffect, useState } from 'react'
import { deleteWebhook, listWebhookDeliveries, sendTestWebhook, updateWebhook } from '../../../api/integrationsApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { WEBHOOK_EVENT_OPTIONS, describeDeliveryTime, describeWebhookDelivery } from '../../../utils/webhookTexts.js'
import { Button } from '../../ui/Button'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { Switch } from '../../ui/Switch'
import { CheckboxGroup } from '../CheckboxGroup'
import styles from '../integrations.module.css'

const TEST_RESULT_DELAY_MILLISECONDS = 2_000

// One webhook (#240): its events, a switch, a test, the latest deliveries, and delete.
export function WebhookItem({ webhook, onChanged, onDeleted }) {
  const { showToast } = useToast()
  const [deliveries, setDeliveries] = useState(/** @type {any[] | null} */ (null))
  const [isOpen, setIsOpen] = useState(false)
  const [isDeleteOpen, setIsDeleteOpen] = useState(false)
  const [isWorking, setIsWorking] = useState(false)
  const [reloadCount, setReloadCount] = useState(0)
  const isSwitchedOffByFailures = !webhook.isEnabled && webhook.failureCount > 0

  useEffect(() => {
    if (!isOpen) {
      return undefined
    }
    let isCancelled = false
    // A test takes a moment to arrive, so a reload waits a little.
    const timer = setTimeout(() => {
      listWebhookDeliveries(webhook.id)
        .then((response) => !isCancelled && setDeliveries(response.deliveries))
        .catch((error) => !isCancelled && showToast({ tone: 'error', message: error.message }))
    }, reloadCount === 0 ? 0 : TEST_RESULT_DELAY_MILLISECONDS)
    return () => {
      isCancelled = true
      clearTimeout(timer)
    }
  }, [isOpen, reloadCount, webhook.id, showToast])

  const run = useCallback(
    async (work) => {
      setIsWorking(true)
      try {
        await work()
      } catch (error) {
        showToast({ tone: 'error', message: error.message })
      } finally {
        setIsWorking(false)
      }
    },
    [showToast],
  )

  const change = (changes) => run(async () => onChanged((await updateWebhook(webhook.id, changes)).webhook))
  const changeEvents = (events) => {
    if (events.length === 0) {
      showToast({ tone: 'error', message: 'Keep at least one event, or switch the webhook off.' })
      return
    }
    change({ events })
  }
  const sendTest = () =>
    run(async () => {
      await sendTestWebhook(webhook.id)
      showToast({ tone: 'success', message: 'Test sent. The result shows below in a moment.' })
      setIsOpen(true)
      setReloadCount((count) => count + 1)
    })
  const confirmDelete = () =>
    run(async () => {
      await deleteWebhook(webhook.id)
      showToast({ tone: 'success', message: 'Webhook deleted.' })
      onDeleted(webhook.id)
    })

  return (
    <article className={styles.item} aria-label={`Webhook ${webhook.url}`}>
      <div className={styles.itemHeader}>
        <code className={styles.url}>{webhook.url}</code>
        <Switch
          label={webhook.isEnabled ? 'On' : 'Off'}
          isLabelVisible
          isChecked={webhook.isEnabled}
          onChange={(isEnabled) => change({ isEnabled })}
          disabled={isWorking}
        />
      </div>
      {isSwitchedOffByFailures && (
        <p className={styles.warning}>Switched off: {webhook.failureCount} events in a row could not be delivered. Check your server, then switch it on again.</p>
      )}
      <CheckboxGroup legend="Send when" options={WEBHOOK_EVENT_OPTIONS} values={webhook.events} onChange={changeEvents} />
      <div className={styles.actions}>
        <Button variant="secondary" size="small" onClick={sendTest} disabled={isWorking || !webhook.isEnabled}>
          Send a test
        </Button>
        <Button variant="ghost" size="small" onClick={() => setIsOpen((current) => !current)} aria-expanded={isOpen}>
          Latest deliveries
        </Button>
        <Button variant="ghost" size="small" onClick={() => setIsDeleteOpen(true)}>
          Delete
        </Button>
      </div>
      {isOpen && deliveries?.length === 0 && <p className={styles.note}>Nothing sent yet.</p>}
      {isOpen && deliveries && deliveries.length > 0 && (
        <ul className={styles.deliveries}>
          {deliveries.map((delivery) => (
            <li key={delivery.id}>
              <code>{delivery.eventType}</code> {describeDeliveryTime(delivery)}. {describeWebhookDelivery(delivery)}
            </li>
          ))}
        </ul>
      )}
      <ConfirmDialog
        isOpen={isDeleteOpen}
        title="Delete this webhook?"
        description={`Nothing more is sent to ${webhook.url}. This cannot be undone.`}
        confirmLabel="Delete webhook"
        onConfirm={confirmDelete}
        onCancel={() => setIsDeleteOpen(false)}
        isWorking={isWorking}
      />
    </article>
  )
}
