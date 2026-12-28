import { useState } from 'react'
import { Check, X } from 'lucide-react'
import { completeActionRequest, decideActionRequest } from '../../../api/actionRequestsApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { describeActionRequest, describeActionRequestSteps } from '../../../utils/actionRequestTexts.js'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { TextArea } from '../../ui/TextArea'
import styles from './ActionRequestItem.module.css'

const NOTE_MAXIMUM_LENGTH = 500
const STATUS_LABELS = { pending: 'Waiting for a decision', approved: 'Approved, to do', rejected: 'Rejected', completed: 'Done' }

// One action request (#236) with the next step: owners and admins approve or reject it, then anyone marks it as done.
// Zenvyro carries nothing out itself, and the texts say so. link: an optional way to the conversation.
/** @param {{ actionRequest: any, canDecide: boolean, onChanged: (actionRequest: any) => void, link?: import('react').ReactNode }} props */
export function ActionRequestItem({ actionRequest, canDecide, onChanged, link = null }) {
  const { showToast } = useToast()
  // approve, reject or null while the dialog is closed.
  const [openDecision, setOpenDecision] = useState(/** @type {string | null} */ (null))
  const [note, setNote] = useState('')
  const [isWorking, setIsWorking] = useState(false)
  const { status, details, decisionNote } = actionRequest
  const title = describeActionRequest(actionRequest)

  const runStep = async (requestStep, successMessage) => {
    setIsWorking(true)
    try {
      const response = await requestStep()
      onChanged(response.actionRequest)
      showToast({ tone: 'success', message: successMessage })
      setOpenDecision(null)
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsWorking(false)
    }
  }

  const openDialog = (decision) => {
    setNote('')
    setOpenDecision(decision)
  }
  const isApproval = openDecision === 'approve'

  return (
    <article className={styles.item} aria-label={title}>
      <header className={styles.header}>
        <p className={styles.title}>{title}</p>
        <span className={`${styles.status} ${styles[status]}`}>{STATUS_LABELS[status] ?? status}</span>
      </header>
      {details ? (
        <p className={styles.text}>{details}</p>
      ) : (
        <p className={styles.text}>The customer asked for this in the chat. Read the conversation before you decide.</p>
      )}
      {decisionNote && <p className={styles.text}>Note: {decisionNote}</p>}
      <ul className={styles.steps}>
        {describeActionRequestSteps(actionRequest).map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ul>
      {link}
      {status === 'pending' && canDecide && (
        <div className={styles.actions}>
          <Button size="small" leadingIcon={<Check size={14} aria-hidden="true" />} onClick={() => openDialog('approve')}>
            Approve
          </Button>
          <Button variant="secondary" size="small" leadingIcon={<X size={14} aria-hidden="true" />} onClick={() => openDialog('reject')}>
            Reject
          </Button>
        </div>
      )}
      {status === 'pending' && !canDecide && <p className={styles.hint}>An owner or admin decides.</p>}
      {status === 'approved' && (
        <div className={styles.actions}>
          <Button size="small" isLoading={isWorking} onClick={() => runStep(() => completeActionRequest(actionRequest.id), 'Marked as done.')}>
            Mark as done
          </Button>
          <span className={styles.hint}>Do it in your shop first.</span>
        </div>
      )}
      <Dialog
        isOpen={openDecision !== null}
        onClose={() => setOpenDecision(null)}
        title={isApproval ? 'Approve this request?' : 'Reject this request?'}
        description={
          isApproval
            ? `${title}. Zenvyro does not carry it out: someone from your team does it in your shop, then marks it as done.`
            : `${title}. The customer is not told automatically: answer them in the conversation.`
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpenDecision(null)} disabled={isWorking}>
              Cancel
            </Button>
            <Button
              variant={isApproval ? 'primary' : 'danger'}
              isLoading={isWorking}
              onClick={() =>
                runStep(
                  () => decideActionRequest(actionRequest.id, openDecision, note.trim()),
                  isApproval ? 'Request approved.' : 'Request rejected.',
                )
              }
            >
              {isApproval ? 'Approve request' : 'Reject request'}
            </Button>
          </>
        }
      >
        <TextArea
          label="Note for your team (optional)"
          rows={3}
          value={note}
          maxLength={NOTE_MAXIMUM_LENGTH}
          onChange={(event) => setNote(event.target.value)}
          data-autofocus
        />
      </Dialog>
    </article>
  )
}
