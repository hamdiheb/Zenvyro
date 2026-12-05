import { Check } from 'lucide-react'
import styles from './SelectableCard.module.css'

// options: [{ value, title, description, icon? }]. A radio group drawn as large cards
// (default mode, model tier). Native radios keep arrow-key navigation.
export function SelectableCardGroup({ name, label, options, value, onChange, disabled = false, columns = 2 }) {
  return (
    <fieldset className={styles.group} disabled={disabled}>
      <legend className="visuallyHidden">{label}</legend>
      <div className={styles.grid} style={{ '--selectable-columns': columns }}>
        {options.map((option) => {
          const isSelected = option.value === value
          const OptionIcon = option.icon
          return (
            <label key={option.value} className={`${styles.card} ${isSelected ? styles.selected : ''}`}>
              <input
                type="radio"
                name={name}
                value={option.value}
                checked={isSelected}
                onChange={() => onChange(option.value)}
                className="visuallyHidden"
              />
              <span className={styles.topRow}>
                {OptionIcon && (
                  <span className={styles.icon}>
                    <OptionIcon size={18} aria-hidden="true" />
                  </span>
                )}
                <span className={styles.title}>{option.title}</span>
                <span className={styles.check} aria-hidden="true">
                  {isSelected && <Check size={14} />}
                </span>
              </span>
              {option.description && <span className={styles.description}>{option.description}</span>}
            </label>
          )
        })}
      </div>
    </fieldset>
  )
}
