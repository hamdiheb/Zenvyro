import { useId } from 'react'
import styles from './TextInput.module.css'

// A labelled input with an optional leading icon and an inline error under the field.
/** @param {import('react').ComponentProps<'input'> & { label?: import('react').ReactNode, errorMessage?: string, hint?: string, leadingIcon?: import('react').ReactNode, trailingAction?: import('react').ReactNode }} props */
export function TextInput({ label, errorMessage = '', hint = '', leadingIcon = null, trailingAction = null, className = '', id, ...inputProperties }) {
  const generatedId = useId()
  const inputId = id || generatedId
  const messageId = `${inputId}-message`
  const hasError = Boolean(errorMessage)

  return (
    <div className={`${styles.field} ${className}`}>
      {label && (
        <label className={styles.label} htmlFor={inputId}>
          {label}
        </label>
      )}
      <div className={`${styles.control} ${hasError ? styles.hasError : ''}`}>
        {leadingIcon && <span className={styles.leadingIcon}>{leadingIcon}</span>}
        <input
          id={inputId}
          className={styles.input}
          aria-invalid={hasError}
          aria-describedby={hasError || hint ? messageId : undefined}
          {...inputProperties}
        />
        {trailingAction}
      </div>
      {(hasError || hint) && (
        <p id={messageId} className={hasError ? styles.errorMessage : styles.hint}>
          {errorMessage || hint}
        </p>
      )}
    </div>
  )
}
