import { useEffect, useState } from 'react'
import { t, tags } from '../i18n/staffTexts.js'
import { getConversationRetention, previewConversationRetention, setConversationRetention } from '../api/dataRequestsApi.js'
import { useToast } from '../hooks/useToast.jsx'
import { formatMonths } from '../utils/formatMonths.js'
import { Button } from '../components/ui/Button'
import { Card } from '../components/ui/Card'
import { ConfirmDialog } from '../components/ui/ConfirmDialog'
import { Select } from '../components/ui/Select'
import { SkeletonRows } from '../components/ui/Skeleton'
import styles from './DataPrivacyPage.module.css'

const OFFERED_MONTHS = [1, 3, 6, 12, 24, 36, 60, 120]

function buildOptions(savedMonths) {
  return [...new Set([...OFFERED_MONTHS, savedMonths])]
    .sort((first, second) => first - second)
    .map((months) => ({ value: String(months), label: formatMonths(months) }))
}

function describeDeletion({ months, conversationCount }) {
  const immediateEffect =
    conversationCount === 0
      ? t('No conversation is that old yet, so nothing is deleted now.')
      : conversationCount === 1
        ? t('1 resolved conversation will be permanently deleted within the next 30 minutes, with everything in it. This cannot be undone.')
        : t('{{conversationCount}} resolved conversations will be permanently deleted within the next 30 minutes, with everything in them. This cannot be undone.', { conversationCount })
  return t('Resolved conversations will be kept for {{months}}. {{immediateEffect}}', { months: formatMonths(months), immediateEffect })
}

// How long resolved conversations are kept (#210). Only the owner changes it. A shorter time deletes data, so it
// first shows how many conversations would go and asks to confirm.
export function ConversationRetentionCard({ isOwner, onChanged }) {
  const { showToast } = useToast()
  const [savedMonths, setSavedMonths] = useState(null)
  const [selectedMonths, setSelectedMonths] = useState(null)
  const [errorMessage, setErrorMessage] = useState('')
  const [isWorking, setIsWorking] = useState(false)
  // { months, conversationCount } while the confirmation is open.
  const [pendingChange, setPendingChange] = useState(null)

  useEffect(() => {
    let isCancelled = false
    getConversationRetention()
      .then(({ retention }) => {
        if (!isCancelled) {
          setSavedMonths(retention.conversationRetentionMonths)
          setSelectedMonths(retention.conversationRetentionMonths)
        }
      })
      .catch((error) => {
        if (!isCancelled) {
          setErrorMessage(error.message)
        }
      })
    return () => {
      isCancelled = true
    }
  }, [])

  const runRequest = async (request) => {
    setIsWorking(true)
    try {
      await request()
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    } finally {
      setIsWorking(false)
    }
  }

  const save = (months) =>
    runRequest(async () => {
      const { retention } = await setConversationRetention(months)
      setSavedMonths(retention.conversationRetentionMonths)
      setSelectedMonths(retention.conversationRetentionMonths)
      setPendingChange(null)
      showToast({ tone: 'success', message: t('Resolved conversations are now kept for {{months}}.', { months: formatMonths(months) }) })
      onChanged()
    })

  const askToConfirm = (months) =>
    runRequest(async () => {
      const { conversationCount } = await previewConversationRetention(months)
      setPendingChange({ months, conversationCount })
    })

  let content
  if (errorMessage) {
    content = <p className={styles.errorText}>{errorMessage}</p>
  } else if (savedMonths === null) {
    content = <SkeletonRows rowCount={1} />
  } else {
    content = (
      <>
        <p className={styles.note}>
          {tags(
              t('A resolved conversation is deleted automatically <b>{{months}}</b> after it was resolved. The customer is deleted with their last conversation. Other conversations are never deleted automatically.', { months: formatMonths(savedMonths) }),
              { b: (words) => <strong>{words}</strong> },
            )}
        </p>
        {isOwner ? (
          <div className={styles.retentionForm}>
            <Select
              label={t('Keep resolved conversations for')}
              options={buildOptions(savedMonths)}
              value={String(selectedMonths)}
              onChange={(value) => setSelectedMonths(Number(value))}
              disabled={isWorking}
            />
            <Button
              variant="secondary"
              onClick={() => (selectedMonths < savedMonths ? askToConfirm(selectedMonths) : save(selectedMonths))}
              disabled={selectedMonths === savedMonths}
              isLoading={isWorking && !pendingChange}
            >
              {t('Save')}
            </Button>
          </div>
        ) : (
          <p className={styles.note}>{t('Only the owner can change this.')}</p>
        )}
      </>
    )
  }

  return (
    <Card title={t('How long conversations are kept')}>
      {content}
      <ConfirmDialog
        isOpen={pendingChange !== null}
        title={t('Keep conversations for a shorter time?')}
        description={pendingChange ? describeDeletion(pendingChange) : ''}
        confirmLabel={t('Keep for a shorter time')}
        onConfirm={() => save(pendingChange.months)}
        onCancel={() => setPendingChange(null)}
        isWorking={isWorking}
      />
    </Card>
  )
}
