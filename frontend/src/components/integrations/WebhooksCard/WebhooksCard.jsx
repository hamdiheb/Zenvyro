import { useEffect, useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { createWebhook, listWebhooks } from '../../../api/integrationsApi.js'
import { WEBHOOK_EVENT_OPTIONS, WEBHOOK_SIGNATURE_SNIPPET } from '../../../utils/webhookTexts.js'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { CodeBlock } from '../../ui/CodeBlock'
import { SkeletonRows } from '../../ui/Skeleton'
import { TextInput } from '../../ui/TextInput'
import { CheckboxGroup } from '../CheckboxGroup'
import { WebhookItem } from '../WebhookItem'
import styles from '../integrations.module.css'

const ALL_EVENTS = WEBHOOK_EVENT_OPTIONS.map(({ value }) => value)

// Webhooks (#240): tells the business's own systems about conversations. The signing secret is shown once.
export function WebhooksCard() {
  const [state, setState] = useState({ isAvailable: true, webhooks: /** @type {any[] | null} */ (null) })
  const [errorMessage, setErrorMessage] = useState('')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState(ALL_EVENTS)
  const [formError, setFormError] = useState('')
  const [newSecret, setNewSecret] = useState('')
  const [isWorking, setIsWorking] = useState(false)
  const { isAvailable, webhooks } = state

  useEffect(() => {
    let isCancelled = false
    listWebhooks()
      .then((response) => !isCancelled && setState(response))
      .catch((error) => !isCancelled && setErrorMessage(error.message))
    return () => {
      isCancelled = true
    }
  }, [])

  const changeList = (change) => setState((current) => ({ ...current, webhooks: change(current.webhooks ?? []) }))

  const openForm = () => {
    setUrl('')
    setEvents(ALL_EVENTS)
    setFormError('')
    setNewSecret('')
    setIsFormOpen(true)
  }

  const create = async (event) => {
    event.preventDefault()
    if (!url.trim() || events.length === 0) {
      setFormError(t('Enter an address, and choose at least one event.'))
      return
    }
    setIsWorking(true)
    try {
      const { webhook, secret } = await createWebhook({ url: url.trim(), events })
      changeList((current) => [...current, webhook])
      setNewSecret(secret)
      setIsFormOpen(false)
    } catch (error) {
      setFormError(error.message)
    } finally {
      setIsWorking(false)
    }
  }

  return (
    <Card title={t('Webhooks')} subtitle={t('Zenvyro calls an address of yours when something happens. It sends ids and states only, no names and no messages.')}>
      <div className={styles.content}>
        {errorMessage && <p className={styles.errorText} role="alert">{errorMessage}</p>}
        {!webhooks && !errorMessage && <SkeletonRows rowCount={2} label={t('Loading webhooks')} />}
        {webhooks && !isAvailable && <p className={styles.note}>{t('Webhooks are not switched on on this server.')}</p>}
        {newSecret && (
          <>
            <p className={styles.warning} role="alert">
              {t('Copy the signing secret now and keep it on your server. It is shown only this once.')}
            </p>
            <CodeBlock code={newSecret} label={t('Signing secret')} isWrapped />
            <CodeBlock code={WEBHOOK_SIGNATURE_SNIPPET} label={t('Check that a call comes from Zenvyro (Node.js)')} />
          </>
        )}
        {webhooks?.map((webhook) => (
          <WebhookItem
            key={webhook.id}
            webhook={webhook}
            onChanged={(changed) => changeList((current) => current.map((item) => (item.id === changed.id ? changed : item)))}
            onDeleted={(webhookId) => changeList((current) => current.filter(({ id }) => id !== webhookId))}
          />
        ))}
        {webhooks && isAvailable && !isFormOpen && (
          <Button variant="secondary" onClick={openForm}>
            {t('New webhook')}
          </Button>
        )}
        {isFormOpen && (
          <form className={styles.form} onSubmit={create} noValidate aria-label={t('New webhook')}>
            <TextInput label={t('Address')} type="url" placeholder="https://example.com/zenvyro" value={url} maxLength={500} onChange={(event) => setUrl(event.target.value)} />
            <CheckboxGroup legend={t('Send when')} options={WEBHOOK_EVENT_OPTIONS} values={events} onChange={setEvents} />
            {formError && <p className={styles.errorText} role="alert">{formError}</p>}
            <div className={styles.actions}>
              <Button type="submit" isLoading={isWorking}>
                {t('Create webhook')}
              </Button>
              <Button variant="ghost" onClick={() => setIsFormOpen(false)} disabled={isWorking}>
                {t('Cancel')}
              </Button>
            </div>
          </form>
        )}
      </div>
    </Card>
  )
}
