import { useEffect, useState } from 'react'
import { t } from '../i18n/staffTexts.js'
import { getOnboarding } from '../api/onboardingApi.js'
import { formatEuropeanDateTime } from '../utils/dateFormatting.js'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import styles from './InstallWidgetPage.module.css'

// Whether the chat was seen on a real website (#241). The server notes it when a page with the chat is opened.
export function InstallStatusCard() {
  const [widget, setWidget] = useState(/** @type {any} */ (null))
  const [errorMessage, setErrorMessage] = useState('')
  const [checkCount, setCheckCount] = useState(0)
  const [isChecking, setIsChecking] = useState(true)

  useEffect(() => {
    let isCancelled = false
    getOnboarding()
      .then((response) => {
        if (!isCancelled) {
          setWidget(response.onboarding.widget)
          setErrorMessage('')
        }
      })
      .catch((error) => !isCancelled && setErrorMessage(error.message))
      .finally(() => !isCancelled && setIsChecking(false))
    return () => {
      isCancelled = true
    }
  }, [checkCount])

  const checkAgain = () => {
    setIsChecking(true)
    setCheckCount((count) => count + 1)
  }

  let statusText = t('Checking…')
  if (errorMessage) {
    statusText = errorMessage
  } else if (widget?.firstSeenAt) {
    statusText = t('Installed. The chat was seen on {{website}}, last on {{lastSeenAt}}.', {
      website: widget.origin ?? t('your website'),
      lastSeenAt: formatEuropeanDateTime(widget.lastSeenAt),
    })
  } else if (widget) {
    statusText = t('Not seen on a website yet. Open a page of your website that has the code, then check again. The test chat and your own computer (localhost) do not count.')
  }

  return (
    <Card title={t('3. Check the install')} subtitle={t('Zenvyro notices the chat when a page of your website that has the code is opened.')}>
      <p className={styles.status} role="status">
        {statusText}
      </p>
      <Button variant="secondary" onClick={checkAgain} isLoading={isChecking}>
        {t('Check again')}
      </Button>
    </Card>
  )
}
