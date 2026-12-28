import { useEffect, useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { createApiKey, deleteApiKey, listApiKeys } from '../../../api/integrationsApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { formatEuropeanDate } from '../../../utils/dateFormatting.js'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { CodeBlock } from '../../ui/CodeBlock'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import { DataTable } from '../../ui/DataTable'
import { SkeletonRows } from '../../ui/Skeleton'
import { TextInput } from '../../ui/TextInput'
import { CheckboxGroup } from '../CheckboxGroup'
import styles from '../integrations.module.css'

const SCOPE_OPTIONS = [
  { value: 'conversations:read', label: t('Read conversations and messages') },
  { value: 'customers:read', label: t('Read customers, with name and email') },
]
const SCOPE_SHORT_LABELS = { 'conversations:read': t('Conversations'), 'customers:read': t('Customers') }

// Keys for the public API (#240). A key is shown once, right after it is made.
export function ApiKeysCard() {
  const { showToast } = useToast()
  const [apiKeys, setApiKeys] = useState(/** @type {any[] | null} */ (null))
  const [errorMessage, setErrorMessage] = useState('')
  const [isFormOpen, setIsFormOpen] = useState(false)
  const [name, setName] = useState('')
  const [scopes, setScopes] = useState(/** @type {string[]} */ ([]))
  const [formError, setFormError] = useState('')
  const [newKey, setNewKey] = useState('')
  const [keyToDelete, setKeyToDelete] = useState(/** @type {any} */ (null))
  const [isWorking, setIsWorking] = useState(false)

  useEffect(() => {
    let isCancelled = false
    listApiKeys()
      .then((response) => !isCancelled && setApiKeys(response.apiKeys))
      .catch((error) => !isCancelled && setErrorMessage(error.message))
    return () => {
      isCancelled = true
    }
  }, [])

  const openForm = () => {
    setName('')
    setScopes([])
    setFormError('')
    setNewKey('')
    setIsFormOpen(true)
  }

  const create = async (event) => {
    event.preventDefault()
    if (!name.trim() || scopes.length === 0) {
      setFormError(t('Give the key a name, and choose what it can read.'))
      return
    }
    setIsWorking(true)
    try {
      const { apiKey, key } = await createApiKey({ name: name.trim(), scopes })
      setApiKeys((current) => [...(current ?? []), apiKey])
      setNewKey(key)
      setIsFormOpen(false)
    } catch (error) {
      setFormError(error.message)
    } finally {
      setIsWorking(false)
    }
  }

  const confirmDelete = async () => {
    setIsWorking(true)
    try {
      await deleteApiKey(keyToDelete.id)
      setApiKeys((current) => current.filter(({ id }) => id !== keyToDelete.id))
      setNewKey('')
      setKeyToDelete(null)
      showToast({ tone: 'success', message: t('API key deleted.') })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsWorking(false)
    }
  }

  const columns = [
    { key: 'name', header: t('Name'), render: (apiKey) => <span className={styles.name}>{apiKey.name}</span> },
    { key: 'start', header: t('Starts with'), render: (apiKey) => <code>{apiKey.keyStart}…</code> },
    { key: 'scopes', header: t('Can read'), render: (apiKey) => apiKey.scopes.map((scope) => SCOPE_SHORT_LABELS[scope] ?? scope).join(', ') },
    { key: 'used', header: t('Last used'), render: (apiKey) => (apiKey.lastUsedAt ? formatEuropeanDate(apiKey.lastUsedAt) : t('Never')) },
    {
      key: 'actions',
      header: <span className="visuallyHidden">{t('Actions')}</span>,
      align: 'end',
      render: (apiKey) => (
        <Button variant="ghost" size="small" onClick={() => setKeyToDelete(apiKey)} aria-label={t('Delete {{name}}', { name: apiKey.name })}>
          {t('Delete')}
        </Button>
      ),
    },
  ]

  return (
    <Card title={t('API keys')} subtitle={t('Let your own systems read conversations and customers. A key cannot change anything.')}>
      <div className={styles.content}>
        {errorMessage && <p className={styles.errorText} role="alert">{errorMessage}</p>}
        {!apiKeys && !errorMessage && <SkeletonRows rowCount={2} label={t('Loading API keys')} />}
        {newKey && (
          <>
            <p className={styles.warning} role="alert">
              {t('Copy the key now and keep it on your server. It is shown only this once.')}
            </p>
            <CodeBlock code={newKey} label={t('API key')} isWrapped />
            <CodeBlock
              code={`curl -H "Authorization: Bearer YOUR_KEY" ${window.location.origin}/api/v1/${apiKeys?.at(-1)?.scopes.includes('conversations:read') ? 'conversations' : 'customers'}`}
              label={t('Try it')}
              isWrapped
            />
          </>
        )}
        {apiKeys?.length === 0 && <p className={styles.note}>{t('No keys yet.')}</p>}
        {apiKeys && apiKeys.length > 0 && <DataTable caption={t('API keys')} columns={columns} rows={apiKeys} getRowId={(apiKey) => apiKey.id} />}
        {apiKeys && !isFormOpen && (
          <Button variant="secondary" onClick={openForm}>
            {t('New API key')}
          </Button>
        )}
        {isFormOpen && (
          <form className={styles.form} onSubmit={create} noValidate aria-label={t('New API key')}>
            <TextInput label={t('Name')} placeholder={t('Monthly reports')} value={name} maxLength={60} onChange={(event) => setName(event.target.value)} />
            <CheckboxGroup legend={t('What it can read')} options={SCOPE_OPTIONS} values={scopes} onChange={setScopes} />
            {formError && <p className={styles.errorText} role="alert">{formError}</p>}
            <div className={styles.actions}>
              <Button type="submit" isLoading={isWorking}>
                {t('Create key')}
              </Button>
              <Button variant="ghost" onClick={() => setIsFormOpen(false)} disabled={isWorking}>
                {t('Cancel')}
              </Button>
            </div>
          </form>
        )}
      </div>
      <ConfirmDialog
        isOpen={Boolean(keyToDelete)}
        title={t('Delete the key "{{value}}"?', { value: keyToDelete?.name ?? '' })}
        description={t('It stops working at once, and every system that uses it loses access. This cannot be undone.')}
        confirmLabel={t('Delete key')}
        onConfirm={confirmDelete}
        onCancel={() => setKeyToDelete(null)}
        isWorking={isWorking}
      />
    </Card>
  )
}
