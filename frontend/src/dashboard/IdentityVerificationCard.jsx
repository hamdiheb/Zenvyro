import { useEffect, useState } from 'react'
import { createIdentitySecret, getIdentityVerification, removeIdentitySecret } from '../api/businessApi.js'
import { useToast } from '../hooks/useToast.jsx'
import { buildServerSnippet, IDENTITY_SNIPPET_LANGUAGES, PAGE_SNIPPET } from '../utils/identitySnippets.js'
import { formatEuropeanDate } from '../utils/dateFormatting.js'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { CodeBlock } from '../components/ui/CodeBlock'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Select } from '../components/ui/Select'
import { SkeletonRows } from '../components/ui/Skeleton'
import styles from './IdentityVerificationCard.module.css'

// Signed customer identity (#217): lets your website tell the chat who is signed in, in a way that cannot be forged.
// The secret is shown once, right after it is made, and never again.
export function IdentityVerificationCard() {
  const { showToast } = useToast()
  const [status, setStatus] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [newSecret, setNewSecret] = useState('')
  const [language, setLanguage] = useState('node')
  const [pendingAction, setPendingAction] = useState('')
  const [isWorking, setIsWorking] = useState(false)

  useEffect(() => {
    let isCancelled = false
    getIdentityVerification()
      .then((response) => !isCancelled && setStatus(response.identityVerification))
      .catch((error) => !isCancelled && setErrorMessage(error.message))
    return () => {
      isCancelled = true
    }
  }, [])

  const make = async () => {
    setIsWorking(true)
    try {
      const { identityVerification } = await createIdentitySecret()
      setNewSecret(identityVerification.secret)
      setStatus({ isEnabled: true, createdAt: identityVerification.createdAt, rotatedAt: identityVerification.rotatedAt })
      setPendingAction('')
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsWorking(false)
    }
  }

  const remove = async () => {
    setIsWorking(true)
    try {
      await removeIdentitySecret()
      setNewSecret('')
      setStatus({ isEnabled: false, createdAt: null, rotatedAt: null })
      setPendingAction('')
      showToast({ tone: 'success', message: 'Signed customer identity is off.' })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsWorking(false)
    }
  }

  let body
  if (errorMessage) {
    body = <p className={styles.errorText} role="alert">{errorMessage}</p>
  } else if (!status) {
    body = <SkeletonRows />
  } else if (!status.isEnabled) {
    body = (
      <>
        <p className={styles.note}>
          Customers who are signed in on your website can be recognised by the chat, with their own history and no
          questions about who they are. Your website's server signs the customer's id with a secret, and Zenvyro checks
          the signature. Without it, whatever a visitor types stays unverified.
        </p>
        <div>
          <Button variant="secondary" onClick={make} isLoading={isWorking}>
            Turn on
          </Button>
        </div>
      </>
    )
  } else {
    const since = status.rotatedAt ?? status.createdAt
    body = (
      <>
        <p className={styles.note} role="status">
          On. The secret was {status.rotatedAt ? 'replaced' : 'made'} on {formatEuropeanDate(since)}. It cannot be shown
          again: if you lost it, replace it.
        </p>
        {newSecret && (
          <div className={styles.secret}>
            <p className={styles.warning} role="alert">
              Copy the secret now and keep it on your server. It is shown only this once.
            </p>
            <CodeBlock code={newSecret} label="Secret" isWrapped />
          </div>
        )}
        <div className={styles.snippets}>
          <Select label="Language" options={IDENTITY_SNIPPET_LANGUAGES} value={language} onChange={setLanguage} />
          <CodeBlock code={buildServerSnippet(language)} label="1. Sign the id on your server" />
          <CodeBlock code={PAGE_SNIPPET} label="2. Give it to the page" />
        </div>
        <div className={styles.actions}>
          <Button variant="secondary" onClick={() => setPendingAction('replace')}>
            Replace secret
          </Button>
          <Button variant="ghost" onClick={() => setPendingAction('remove')}>
            Turn off
          </Button>
        </div>
      </>
    )
  }

  return (
    <Card title="Signed customer identity" subtitle="Recognise the customers who are signed in on your website.">
      <div className={styles.content}>{body}</div>
      <ConfirmDialog
        isOpen={pendingAction === 'replace'}
        title="Replace the secret?"
        description="You get a new secret at once. Signatures made with the old one stop working, so signed-in customers chat as unverified visitors until your website uses the new secret."
        confirmLabel="Replace secret"
        onConfirm={make}
        onCancel={() => setPendingAction('')}
        isWorking={isWorking}
      />
      <ConfirmDialog
        isOpen={pendingAction === 'remove'}
        title="Turn off signed customer identity?"
        description="The secret is deleted. Chats that were verified stay linked to their customers, but new chats are all unverified."
        confirmLabel="Turn off"
        onConfirm={remove}
        onCancel={() => setPendingAction('')}
        isWorking={isWorking}
      />
    </Card>
  )
}
