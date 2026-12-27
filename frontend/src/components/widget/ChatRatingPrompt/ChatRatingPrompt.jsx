import { useState } from 'react'
import { Star } from 'lucide-react'
import { Button } from '../../ui/Button'
import { TextArea } from '../../ui/TextArea'
import styles from './ChatRatingPrompt.module.css'
import { useTranslation } from 'react-i18next'

const SCORES = [1, 2, 3, 4, 5]
const COMMENT_MAXIMUM_LENGTH = 1000

// Asks for a rating when the conversation is resolved (#216): 1 to 5 stars, then an optional comment. Nothing is sent
// before "Send rating", and the visitor can write a message instead.
export function ChatRatingPrompt({ onRate }) {
  const { t } = useTranslation()
  const [score, setScore] = useState(null)
  const [comment, setComment] = useState('')
  const [isSending, setIsSending] = useState(false)

  const submitRating = async (submitEvent) => {
    submitEvent.preventDefault()
    setIsSending(true)
    const isSaved = await onRate({ score, comment: comment.trim() })
    // Once it is saved this form is gone.
    if (!isSaved) {
      setIsSending(false)
    }
  }

  return (
    <form className={styles.prompt} onSubmit={submitRating}>
      <fieldset className={styles.scores}>
        <legend className={styles.question}>{t('widget.rating.question')}</legend>
        {SCORES.map((value) => (
          <label key={value} className={`${styles.score} ${score !== null && value <= score ? styles.isFilled : ''}`}>
            <input
              type="radio"
              name="score"
              className="visuallyHidden"
              value={value}
              checked={score === value}
              onChange={() => setScore(value)}
            />
            <Star size={26} aria-hidden="true" />
            <span className="visuallyHidden">{value === 1 ? t('widget.rating.oneStar') : t('widget.rating.stars', { count: value })}</span>
          </label>
        ))}
      </fieldset>
      {score !== null && (
        <>
          <TextArea
            label={t('widget.rating.comment')}
            rows={2}
            maxLength={COMMENT_MAXIMUM_LENGTH}
            value={comment}
            onChange={(changeEvent) => setComment(changeEvent.target.value)}
          />
          <Button type="submit" isFullWidth isLoading={isSending}>
            {t('widget.rating.send')}
          </Button>
        </>
      )}
    </form>
  )
}
