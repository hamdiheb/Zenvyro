import { useEffect, useRef } from 'react'
import styles from './CannedResponseMenu.module.css'
import { t } from '../../../i18n/staffTexts.js'

export function buildCannedResponseOptionId(menuId, cannedResponseId) {
  return `${menuId}-${cannedResponseId}`
}

// The list above the reply box while a "/" shortcut is typed (#222). Focus stays in the text box, which handles the
// keys and points at the active option with aria-activedescendant.
export function CannedResponseMenu({ menuId, options, activeIndex, onSelect, onActiveIndexChange }) {
  const activeOptionReference = useRef(null)

  useEffect(() => {
    activeOptionReference.current?.scrollIntoView?.({ block: 'nearest' })
  }, [activeIndex])

  return (
    <ul id={menuId} className={styles.menu} role="listbox" aria-label={t('Canned responses')}>
      {options.map((option, index) => (
        // The text box handles the keys.
        // eslint-disable-next-line jsx-a11y/click-events-have-key-events
        <li
          key={option.id}
          id={buildCannedResponseOptionId(menuId, option.id)}
          ref={index === activeIndex ? activeOptionReference : null}
          className={`${styles.option} ${index === activeIndex ? styles.active : ''}`}
          role="option"
          aria-selected={index === activeIndex}
          // Keeps the focus and the caret in the text box.
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => onActiveIndexChange(index)}
          onClick={() => onSelect(option)}
        >
          <span className={styles.shortcut}>/{option.shortcutText}</span>
          <span className={styles.preview}>{option.body}</span>
        </li>
      ))}
    </ul>
  )
}
