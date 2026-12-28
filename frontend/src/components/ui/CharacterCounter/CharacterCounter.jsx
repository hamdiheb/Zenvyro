import styles from './CharacterCounter.module.css'

const NEAR_LIMIT_RATIO = 0.9

// "120 / 5000" under a text field. Turns amber near the limit and red past it.
/** @param {{ currentLength: number, maximumLength: number, id?: string }} props */
export function CharacterCounter({ currentLength, maximumLength, id }) {
  const isOverLimit = currentLength > maximumLength
  const isNearLimit = !isOverLimit && currentLength >= maximumLength * NEAR_LIMIT_RATIO
  return (
    <span id={id} className={`${styles.counter} ${isNearLimit ? styles.near : ''} ${isOverLimit ? styles.over : ''}`}>
      {currentLength} / {maximumLength}
    </span>
  )
}
