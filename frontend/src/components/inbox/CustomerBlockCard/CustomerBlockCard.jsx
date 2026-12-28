import { useState } from 'react'
import { Ban, RotateCcw } from 'lucide-react'
import { setCustomerBlocked } from '../../../api/dataRequestsApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import { Button } from '../../ui/Button'
import { Card } from '../../ui/Card'
import { ConfirmDialog } from '../../ui/ConfirmDialog'
import styles from './CustomerBlockCard.module.css'

// Blocks a customer who misuses the chat (#166). Owners and admins only; the server checks too. The new state comes
// back through the live conversation update, for everyone who has the inbox open. Other pages pass onChanged.
/** @param {{ customerId: string, isBlocked: boolean, onChanged?: () => void }} props */
export function CustomerBlockCard({ customerId, isBlocked, onChanged }) {
  const { showToast } = useToast()
  const [isConfirming, setIsConfirming] = useState(false)
  const [isWorking, setIsWorking] = useState(false)

  const change = async (nextIsBlocked) => {
    setIsWorking(true)
    try {
      await setCustomerBlocked(customerId, nextIsBlocked)
      showToast({ tone: 'success', message: nextIsBlocked ? 'Customer blocked. Their chat is closed.' : 'Customer unblocked. They can chat again.' })
      onChanged?.()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsWorking(false)
      setIsConfirming(false)
    }
  }

  return (
    <Card title="Block customer" padding="small">
      <p className={styles.note}>
        {isBlocked ? 'This customer is blocked and cannot use the chat.' : 'For spam or abuse. Their chat closes at once. Nothing is deleted.'}
      </p>
      {isBlocked ? (
        <Button variant="secondary" size="small" leadingIcon={<RotateCcw size={14} aria-hidden="true" />} isLoading={isWorking} onClick={() => change(false)}>
          Unblock
        </Button>
      ) : (
        <Button variant="danger" size="small" leadingIcon={<Ban size={14} aria-hidden="true" />} onClick={() => setIsConfirming(true)}>
          Block
        </Button>
      )}
      <ConfirmDialog
        isOpen={isConfirming}
        title="Block this customer?"
        description="Their chat closes and they cannot write or read it until you unblock them. Someone who did not sign in on your website can still start a new chat from another browser."
        confirmLabel="Block customer"
        onConfirm={() => change(true)}
        onCancel={() => setIsConfirming(false)}
        isWorking={isWorking}
      />
    </Card>
  )
}
