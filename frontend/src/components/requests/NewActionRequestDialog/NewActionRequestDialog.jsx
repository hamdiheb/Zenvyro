import { useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { createActionRequest } from '../../../api/actionRequestsApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { ACTION_REQUEST_KIND_LABELS } from '../../../utils/actionRequestTexts.js'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { Select } from '../../ui/Select'
import { TextArea } from '../../ui/TextArea'
import { TextInput } from '../../ui/TextInput'
import styles from './NewActionRequestDialog.module.css'

const KIND_OPTIONS = Object.entries(ACTION_REQUEST_KIND_LABELS).map(([value, label]) => ({ value, label }))

// Asks for a refund, a cancellation or something else in one conversation (#236). Mount it again (key) per opening.
export function NewActionRequestDialog({ conversationId, isOpen, onClose, onCreated }) {
  const { showToast } = useToast()
  const [kind, setKind] = useState('refund')
  const [orderName, setOrderName] = useState('')
  const [details, setDetails] = useState('')
  const [detailsError, setDetailsError] = useState('')
  const [isSaving, setIsSaving] = useState(false)

  const submit = async () => {
    if (!details.trim()) {
      setDetailsError(t('Say what should be done, and why.'))
      return
    }
    setIsSaving(true)
    try {
      const { actionRequest } = await createActionRequest(conversationId, { kind, details: details.trim(), orderName: orderName.trim() })
      onCreated(actionRequest)
      showToast({ tone: 'success', message: t('Request sent.') })
      onClose()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsSaving(false)
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onClose={onClose}
      title={t('New request')}
      description={t('An owner or admin approves or rejects it. The customer does not see it.')}
      footer={
        <>
          <Button variant="secondary" onClick={onClose} disabled={isSaving}>
            {t('Cancel')}
          </Button>
          <Button onClick={submit} isLoading={isSaving}>
            {t('Send request')}
          </Button>
        </>
      }
    >
      <div className={styles.fields}>
        <Select label={t('What is needed')} options={KIND_OPTIONS} value={kind} onChange={setKind} />
        <TextInput label={t('Order number (optional)')} value={orderName} maxLength={40} onChange={(event) => setOrderName(event.target.value)} />
        <TextArea
          label={t('What should be done, and why')}
          rows={4}
          value={details}
          maxLength={500}
          onChange={(event) => {
            setDetails(event.target.value)
            setDetailsError('')
          }}
          errorMessage={detailsError}
          data-autofocus
        />
      </div>
    </Dialog>
  )
}
