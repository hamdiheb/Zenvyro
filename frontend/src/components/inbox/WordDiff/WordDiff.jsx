import { Fragment, useMemo } from 'react'
import { computeWordDiff } from '../../../utils/wordDiff.js'
import styles from './WordDiff.module.css'

// The suggestion with the agent's removed words struck through in red and added words in green.
// <del> and <ins> tell screen readers what changed, so colour is not the only signal.
export function WordDiff({ originalText, suggestedText, isCaseSensitive = false, className = '' }) {
  const diffParts = useMemo(
    () => computeWordDiff(originalText, suggestedText, { isCaseSensitive }),
    [originalText, suggestedText, isCaseSensitive],
  )
  return (
    <p className={`${styles.diff} ${className}`}>
      {diffParts.map((diffPart, partIndex) => (
        <Fragment key={partIndex}>
          {partIndex > 0 && ' '}
          {diffPart.type === 'same' && <span>{diffPart.text}</span>}
          {diffPart.type === 'removed' && <del className={styles.removed}>{diffPart.text}</del>}
          {diffPart.type === 'added' && <ins className={styles.added}>{diffPart.text}</ins>}
        </Fragment>
      ))}
    </p>
  )
}
