import { t } from '../../../i18n/staffTexts.js'
import { Button } from '../Button'
import { Dialog } from '../Dialog'

// "Are you sure?" for deletes and removals. onConfirm may be async; isWorking shows the spinner.
export function ConfirmDialog({
  isOpen,
  title,
  description,
  confirmLabel,
  onConfirm,
  onCancel,
  isWorking = false,
  cancelLabel = t('Cancel'),
}) {
  return (
    <Dialog
      isOpen={isOpen}
      onClose={onCancel}
      title={title}
      description={description}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} disabled={isWorking} data-autofocus>
            {cancelLabel}
          </Button>
          <Button variant="danger" onClick={onConfirm} isLoading={isWorking}>
            {confirmLabel}
          </Button>
        </>
      }
    />
  )
}
