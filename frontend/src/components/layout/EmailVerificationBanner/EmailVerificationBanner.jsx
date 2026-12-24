import { useState } from 'react'
import { MailWarning } from 'lucide-react'
import { resendVerificationEmail } from '../../../api/authenticationApi.js'
import { useToast } from '../../../hooks/useToast.jsx'
import styles from './EmailVerificationBanner.module.css'

// Shown on every staff page until the signed-in person confirms their email (#205). For the owner it also says
// what waits on it: the chat widget, AI replies, and the account itself after 7 days.
export function EmailVerificationBanner({ email, isOwner }) {
  const { showToast } = useToast()
  const [isSending, setIsSending] = useState(false)

  const sendAgain = async () => {
    setIsSending(true)
    try {
      await resendVerificationEmail()
      showToast({ tone: 'success', message: `A new link is on its way to ${email}.` })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsSending(false)
    }
  }

  return (
    <div className={styles.banner} role="status">
      <MailWarning size={16} className={styles.icon} aria-hidden="true" />
      <p className={styles.text}>
        Confirm your email: we sent a link to <strong>{email}</strong>.
        {isOwner &&
          ' Until you confirm, your chat widget and AI replies stay off, and an account not confirmed within 7 days is deleted.'}{' '}
        <button type="button" className={styles.action} onClick={sendAgain} disabled={isSending}>
          {isSending ? 'Sending…' : 'Send the link again'}
        </button>
      </p>
    </div>
  )
}
