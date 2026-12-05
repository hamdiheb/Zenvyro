import styles from './Switch.module.css'

// An on/off toggle (role="switch"). label is the accessible name; set isLabelVisible to show it.
export function Switch({ isChecked, onChange, label, isLabelVisible = false, disabled = false, className = '' }) {
  return (
    <label className={`${styles.wrapper} ${disabled ? styles.disabled : ''} ${className}`}>
      <button
        type="button"
        role="switch"
        aria-checked={isChecked}
        aria-label={label}
        className={`${styles.track} ${isChecked ? styles.checked : ''}`}
        onClick={() => onChange(!isChecked)}
        disabled={disabled}
      >
        <span className={styles.thumb} aria-hidden="true" />
      </button>
      {isLabelVisible && <span className={styles.label}>{label}</span>}
    </label>
  )
}
