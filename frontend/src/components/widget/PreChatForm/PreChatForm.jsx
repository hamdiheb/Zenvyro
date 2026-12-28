import { useState } from 'react'
import { Button } from '../../ui/Button'
import { TextInput } from '../../ui/TextInput'
import styles from './PreChatForm.module.css'
import { Trans, useTranslation } from 'react-i18next'

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

// Name and email before the chat starts: optional ("Skip" starts as "Website visitor"), or required when the business says so
// (#208). Says that AI may answer, and links the business's privacy notice (#209).
// settings: privacyNoticeUrl, requireName, requireEmail, offlineMessage, emailReplies. Only an https address is ever used as a link.
export function PreChatForm({ businessName, settings, onStart, isStarting, errorMessage }) {
  const { t } = useTranslation()
  const { requireName = false, requireEmail = false, offlineMessage = null, emailReplies = false } = settings ?? {}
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
    const newNameError = requireName && !trimmedName ? t('widget.preChat.enterName') : ''
    let newEmailError = ''
    if (requireEmail && !trimmedEmail) {
      newEmailError = t('widget.preChat.enterEmail')
    } else if (trimmedEmail && !EMAIL_PATTERN.test(trimmedEmail)) {
      newEmailError = requireEmail ? t('widget.preChat.validEmail') : t('widget.preChat.validEmailOrEmpty')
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
        <h2 className={styles.title}>{t('widget.preChat.title')}</h2>
        <p className={styles.description}>
          {isAnythingRequired
            ? t('widget.preChat.descriptionRequired', { businessName })
            : t('widget.preChat.descriptionOptional', { businessName })}
        </p>
      </div>
      {offlineMessage && (
        <p className={styles.offlineMessage} role="status">
          {offlineMessage}
        </p>
      )}
      <TextInput
        label={requireName ? t('widget.preChat.name') : t('widget.preChat.nameOptional')}
        autoComplete="name"
        placeholder={t('widget.preChat.namePlaceholder')}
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
        label={requireEmail ? t('widget.preChat.email') : t('widget.preChat.emailOptional')}
        type="email"
        autoComplete="email"
        placeholder={t('widget.preChat.emailPlaceholder')}
        value={visitorEmail}
        onChange={(event) => {
          setVisitorEmail(event.target.value)
          setEmailError('')
        }}
        errorMessage={emailError}
        hint={emailReplies ? t('widget.preChat.emailHint') : ''}
        required={requireEmail}
      />
      {errorMessage && (
        <p className={styles.errorMessage} role="alert">
          {errorMessage}
        </p>
      )}
      <div className={styles.actions}>
        <p className={styles.disclosure}>
          {t('widget.preChat.aiDisclosure')}
          {privacyNoticeUrl && (
            <>
              {' '}
              <Trans
                i18nKey="widget.preChat.privacy"
                values={{ businessName }}
                // eslint-disable-next-line jsx-a11y/anchor-has-content -- the translation is the content
                components={{ policy: <a href={privacyNoticeUrl} target="_blank" rel="noopener noreferrer" /> }}
              />
            </>
          )}
        </p>
        <Button type="submit" isFullWidth isLoading={isStarting}>
          {t('widget.preChat.start')}
        </Button>
        {!isAnythingRequired && (
          <Button variant="ghost" isFullWidth onClick={() => onStart({})} disabled={isStarting}>
            {t('widget.preChat.skip')}
          </Button>
        )}
      </div>
    </form>
  )
}
