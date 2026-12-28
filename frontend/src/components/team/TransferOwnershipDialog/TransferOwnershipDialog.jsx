import { useState } from 'react'
import { t } from '../../../i18n/staffTexts.js'
import { transferOwnership } from '../../../api/usersApi.js'
import { Button } from '../../ui/Button'
import { Dialog } from '../../ui/Dialog'
import { PasswordInput } from '../../ui/PasswordInput'
import styles from './TransferOwnershipDialog.module.css'

// The owner hands the workspace to an admin (#207), confirming with their own password. newOwner: { id, name }.
// Mount it with a new key each time it opens so the password starts empty. onTransferred gets the server's answer.
export function TransferOwnershipDialog({ newOwner, onClose, onTransferred }) {
  const [password, setPassword] = useState('')
  const [errorMessage, setErrorMessage] = useState('')
  const [isSubmitting, setIsSubmitting] = useState(false)

  const close = () => {
    if (!isSubmitting) {
      onClose()
    }
  }

  const submit = async (event) => {
    event.preventDefault()
    if (!password) {
      return
    }
    setIsSubmitting(true)
    setErrorMessage('')
    try {
      const transferResponse = await transferOwnership({ userId: newOwner.id, password })
      onTransferred(transferResponse)
    } catch (error) {
      setErrorMessage(error.message)
      setIsSubmitting(false)
    }
  }

  return (
    <Dialog
      isOpen={Boolean(newOwner)}
      onClose={close}
      title={t('Make {{name}} the owner?', { name: newOwner?.name ?? '' })}
      description={t('There is one owner per workspace. You become an admin: you can still manage the team and settings, but only the new owner can delete the workspace or hand it on. They are signed out once and sign in again as the owner.')}
    >
      <form className={styles.form} onSubmit={submit}>
        <PasswordInput
          label={t('Your password')}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
          autoComplete="current-password"
          errorMessage={errorMessage}
          data-autofocus
        />
        <div className={styles.actions}>
          <Button variant="secondary" onClick={close} disabled={isSubmitting}>
            {t('Keep ownership')}
          </Button>
          <Button type="submit" variant="danger" isLoading={isSubmitting} disabled={!password}>
            {t('Make owner')}
          </Button>
        </div>
      </form>
    </Dialog>
  )
}
