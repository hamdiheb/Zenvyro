import { useId, useState } from 'react'
import { X } from 'lucide-react'
import styles from './TagInput.module.css'
import { t } from '../../../i18n/staffTexts.js'

// Tags as removable chips. Enter or a comma adds the typed tag; Backspace on an empty field removes the last.
// Mirrors the backend's rules: at most maximumTags tags of 1 to maximumTagLength characters, no duplicates.
export function TagInput({ label, tags, onChange, maximumTags = 20, maximumTagLength = 50, errorMessage = '', hint = '', placeholder = t('Type a tag and press Enter') }) {
  const [typedText, setTypedText] = useState('')
  const inputId = useId()
  const messageId = `${inputId}-message`
  const isFull = tags.length >= maximumTags

  const addTypedTag = () => {
    const newTag = typedText.trim().slice(0, maximumTagLength)
    setTypedText('')
    if (newTag && !isFull && !tags.some((existingTag) => existingTag.toLowerCase() === newTag.toLowerCase())) {
      onChange([...tags, newTag])
    }
  }

  const handleKeyDown = (event) => {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault()
      addTypedTag()
    } else if (event.key === 'Backspace' && typedText === '' && tags.length > 0) {
      onChange(tags.slice(0, -1))
    }
  }

  return (
    <div className={styles.field}>
      <label className={styles.label} htmlFor={inputId}>
        {label}
      </label>
      <div className={`${styles.control} ${errorMessage ? styles.hasError : ''}`}>
        {tags.map((tag) => (
          <span key={tag} className={styles.tag}>
            {tag}
            <button type="button" className={styles.removeButton} onClick={() => onChange(tags.filter((existingTag) => existingTag !== tag))} aria-label={t('Remove tag {{tag}}', { tag })}>
              <X size={12} aria-hidden="true" />
            </button>
          </span>
        ))}
        <input
          id={inputId}
          className={styles.input}
          value={typedText}
          onChange={(event) => setTypedText(event.target.value)}
          onKeyDown={handleKeyDown}
          onBlur={addTypedTag}
          placeholder={tags.length === 0 ? placeholder : ''}
          disabled={isFull}
          maxLength={maximumTagLength}
          aria-invalid={Boolean(errorMessage)}
          aria-describedby={errorMessage || hint ? messageId : undefined}
        />
      </div>
      {(errorMessage || hint) && (
        <p id={messageId} className={errorMessage ? styles.errorMessage : styles.hint}>
          {errorMessage || hint}
        </p>
      )}
    </div>
  )
}
