import { useState } from 'react'
import { Download, Trash2 } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { deleteCustomer, exportCustomerData } from '../../../api/dataRequestsApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { downloadJson } from '../../../utils/downloadJson.js'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { Dialog } from '../../ui/Dialog'
import { TextInput } from '../../ui/TextInput'
import styles from './CustomerDataCard.module.css'

// Data requests for the customer of this conversation (#203). Owners and admins only; the server checks too.
// Export downloads everything stored about the customer as JSON. Delete removes the customer and every
// conversation of theirs at once, after the staff member types the customer's name.
export function CustomerDataCard({ customerId, customerName, onCustomerDeleted }) {
  const { showToast } = useToast()
  const [isExporting, setIsExporting] = useState(false)
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false)

  const exportData = async () => {
    setIsExporting(true)
    try {
      const exportDocument = await exportCustomerData(customerId)
      downloadJson(exportDocument, `customer-${customerId}.json`)
      showToast({ tone: 'success', message: t('Customer data downloaded. Check it before you send it on.') })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsExporting(false)
    }
  }

  return (
    <Card title={t('Customer data')} padding="small">
      <p className={styles.note}>{t('For a customer who asks for a copy of their data, or for it to be erased.')}</p>
      <div className={styles.actions}>
        <Button
          variant="secondary"
          size="small"
          leadingIcon={<Download size={14} aria-hidden="true" />}
          isLoading={isExporting}
          onClick={exportData}
        >
          {t('Export data')}
        </Button>
        <Button
          variant="danger"
          size="small"
          leadingIcon={<Trash2 size={14} aria-hidden="true" />}
          onClick={() => setIsDeleteDialogOpen(true)}
        >
          {t('Delete customer')}
        </Button>
      </div>
      <DeleteCustomerDialog
        isOpen={isDeleteDialogOpen}
        customerId={customerId}
        customerName={customerName}
        onClose={() => setIsDeleteDialogOpen(false)}
        onDeleted={(result) => {
          setIsDeleteDialogOpen(false)
          showToast({
            tone: 'success',
            message:
              result.conversationCount === 1
                ? t('Customer deleted with 1 conversation.')
                : t('Customer deleted with {{conversationCount}} conversations.', { conversationCount: result.conversationCount }),
          })
          onCustomerDeleted()
        }}
      />
    </Card>
  )
}

function DeleteCustomerDialog({ isOpen, customerId, customerName, onClose, onDeleted }) {
  const [typedName, setTypedName] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isDeleting, setIsDeleting] = useState(false)
  const isNameTyped = typedName.trim() === customerName.trim()

  const close = () => {
    if (isDeleting) {
      return
    }
    setTypedName('')
    setErrorMessage('')
    onClose()
  }

  const confirmDeletion = async (event) => {
    event.preventDefault()
    if (!isNameTyped) {
      return
    }
    setIsDeleting(true)
    setErrorMessage('')
    try {
      const result = await deleteCustomer(customerId, typedName)
      setTypedName('')
      onDeleted(result)
    } catch (error) {
      setErrorMessage(error.message)
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onClose={close}
      title={t('Delete this customer?')}
      description={t('This permanently deletes the customer and all their conversations, messages, notes and AI data. It cannot be undone. Export their data first if they asked for a copy.')}
    >
      <form className={styles.dialogForm} onSubmit={confirmDeletion}>
        <TextInput
          label={t('Type "{{customerName}}" to confirm', { customerName })}
          value={typedName}
          onChange={(event) => setTypedName(event.target.value)}
          autoComplete="off"
          errorMessage={errorMessage}
          data-autofocus
        />
        <div className={styles.dialogActions}>
          <Button variant="secondary" onClick={close} disabled={isDeleting}>
            {t('Cancel')}
          </Button>
          <Button type="submit" variant="danger" isLoading={isDeleting} disabled={!isNameTyped}>
            {t('Delete permanently')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
