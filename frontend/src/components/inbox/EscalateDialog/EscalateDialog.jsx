import { useId, useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { Button } from '../../ui/Button'
import { CharacterCounter } from '../../ui/CharacterCounter'
import { Dialog } from '../../ui/Dialog'
import { TextArea } from '../../ui/TextArea'
import styles from './EscalateDialog.module.css'

const REASON_MAXIMUM_LENGTH = 500

// A small dialog for the optional reason when an agent escalates a conversation (at most 500 characters).
// onConfirm(reason) returns when the request is done; the page closes the dialog.
export function EscalateDialog({ isOpen, onClose, onConfirm, isSaving }) {
  const [reasonText, setReasonText] = useState('')
  const counterId = useId()
  const isTooLong = reasonText.length > REASON_MAXIMUM_LENGTH

  const closeDialog = () => {
    setReasonText('')
    onClose()
  }

  const confirm = async () => {
    const isEscalated = await onConfirm(reasonText.trim())
    if (isEscalated) {
      setReasonText('')
    }
  }

  return (
    <Dialog
      isOpen={isOpen}
      onClose={closeDialog}
      title={t('Escalate this conversation')}
      description={t('It switches to Human Copilot and shows a red banner to your team. A reason helps whoever picks it up.')}
      footer={
        <>
          <Button variant="secondary" onClick={closeDialog} disabled={isSaving}>
            {t('Cancel')}
          </Button>
          <Button variant="primary" onClick={confirm} isLoading={isSaving} disabled={isTooLong}>
            {t('Escalate')}
          </Button>
        </>
      }
    >
      <TextArea
        label={t('Reason (optional)')}
        rows={4}
        value={reasonText}
        onChange={(event) => setReasonText(event.target.value)}
        placeholder={t('For example: Asked for a refund and is upset')}
        aria-describedby={counterId}
        errorMessage={isTooLong ? t('Reason must be at most {{limit}} characters.', { limit: REASON_MAXIMUM_LENGTH }) : ''}
        data-autofocus
      />
      <div className={styles.counter}>
        <CharacterCounter id={counterId} currentLength={reasonText.length} maximumLength={REASON_MAXIMUM_LENGTH} />
      </div>
    </Dialog>
  )
}
