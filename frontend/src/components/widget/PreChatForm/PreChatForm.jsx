import { useState } from 'react'
import { Button } from '../../ui/Button'
import { TextInput } from '../../ui/TextInput'
import styles from './PreChatForm.module.css'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Name and email before the chat starts: optional ("Skip" starts as "Website visitor"), or required when the business says so
// (#208). Says that AI may answer, and links the business's privacy notice (#209).
// settings: privacyNoticeUrl, requireName, requireEmail, offlineMessage. Only an https address is ever used as a link.
export function PreChatForm({ businessName, settings, onStart, isStarting, errorMessage }) {
  const { requireName = false, requireEmail = false, offlineMessage = null } = settings ?? {}
  const privacyNoticeUrl = settings?.privacyNoticeUrl?.startsWith('https://') ? settings.privacyNoticeUrl : null
  const isAnythingRequired = requireName || requireEmail
  const [visitorName, setVisitorName] = useState('')
  const [visitorEmail, setVisitorEmail] = useState('')
  const [nameError, setNameError] = useState('')
  const [emailError, setEmailError] = useState('')

  const handleSubmit = (event) => {
    event.preventDefault()
    const trimmedName = visitorName.trim()
    const trimmedEmail = visitorEmail.trim()
    const newNameError = requireName && !trimmedName ? 'Enter your name.' : ''
    let newEmailError = ''
    if (requireEmail && !trimmedEmail) {
      newEmailError = 'Enter your email.'
    } else if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      newEmailError = requireEmail ? 'Enter a valid email.' : 'Enter a valid email, or leave it empty.'
    }
    setNameError(newNameError)
    setEmailError(newEmailError)
    if (newNameError || newEmailError) {
      return
    }
    onStart({ name: trimmedName, email: trimmedEmail })
  }

  return (
    <form className={styles.preChatForm} onSubmit={handleSubmit} noValidate>
      <div>
        <h2 className={styles.title}>Hi there 👋</h2>
        <p className={styles.description}>
          {isAnythingRequired
            ? `Tell ${businessName} who you are so they can follow up.`
            : `Tell ${businessName} who you are so they can follow up. Both fields are optional.`}
        </p>
      </div>
      {offlineMessage && (
        <p className={styles.offlineMessage} role="status">
          {offlineMessage}
        </p>
      )}
      <TextInput
        label={requireName ? 'Name' : 'Name (optional)'}
        autoComplete="name"
        placeholder="Your name"
        maxLength={120}
        value={visitorName}
        onChange={(event) => {
          setVisitorName(event.target.value)
          setNameError('')
        }}
        errorMessage={nameError}
        required={requireName}
      />
      <TextInput
        label={requireEmail ? 'Email' : 'Email (optional)'}
        type="email"
        autoComplete="email"
        placeholder="you@example.com"
        value={visitorEmail}
        onChange={(event) => {
          setVisitorEmail(event.target.value)
          setEmailError('')
        }}
        errorMessage={emailError}
        required={requireEmail}
      />
      {errorMessage && (
        <p className={styles.errorMessage} role="alert">
          {errorMessage}
        </p>
      )}
      <div className={styles.actions}>
        <p className={styles.disclosure}>
          Replies may be written by AI.
          {privacyNoticeUrl && (
            <>
              {' '}
              How {businessName} uses your data:{' '}
              <a href={privacyNoticeUrl} target="_blank" rel="noopener noreferrer">
                privacy notice
              </a>
              .
            </>
          )}
        </p>
        <Button type="submit" isFullWidth isLoading={isStarting}>
          Start chat
        </Button>
        {!isAnythingRequired && (
          <Button variant="ghost" isFullWidth onClick={() => onStart({})} disabled={isStarting}>
            Skip
          </Button>
        )}
      </div>
    </form>
  )
}
