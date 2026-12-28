import { useState } from 'react'
import { Eye, EyeOff, Lock } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { TextInput } from '../TextInput'
import styles from './PasswordInput.module.css'

// A password field with a show / hide toggle. Everything else is passed to TextInput.
export function PasswordInput({ leadingIcon = <Lock size={16} />, ...textInputProperties }) {
  const [isVisible, setIsVisible] = useState(false)
  return (
    <TextInput
      {...textInputProperties}
      type={isVisible ? 'text' : 'password'}
      leadingIcon={leadingIcon}
      trailingAction={
        <button
          type="button"
          className={styles.toggle}
          onClick={() => setIsVisible((wasVisible) => !wasVisible)}
          aria-label={isVisible ? t('Hide password') : t('Show password')}
          aria-pressed={isVisible}
        >
          {isVisible ? <EyeOff size={16} aria-hidden="true" /> : <Eye size={16} aria-hidden="true" />}
        </button>
      }
    />
  )
}
