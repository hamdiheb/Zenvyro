import styles from './Skeleton.module.css'
import { t } from '../../../i18n/staffTexts.js'

// A shimmering placeholder in the shape of the content that is loading. Pages compose several
// of these instead of showing a full-page spinner. shape: line | block | circle.
/** @param {{ width?: string | number, height?: string | number, shape?: string, className?: string }} props */
export function Skeleton({ width = '100%', height = 14, shape = 'line', className = '' }) {
  return (
    <span
      className={`${styles.skeleton} ${styles[shape]} ${className}`}
      style={{ width, height: shape === 'circle' ? width : height }}
      aria-hidden="true"
    />
  )
}

// A table-shaped loading state: rowCount rows of columnCount bars, announced once to screen readers.
export function SkeletonRows({ rowCount = 4, columnCount = 4, label = t('Loading') }) {
  return (
    <div className={styles.rows} role="status">
      <span className="visuallyHidden">{label}</span>
      {Array.from({ length: rowCount }, (_unused, rowIndex) => (
        <div key={rowIndex} className={styles.row}>
          {Array.from({ length: columnCount }, (_alsoUnused, columnIndex) => (
            <Skeleton key={columnIndex} width={columnIndex === 0 ? '40%' : '20%'} />
          ))}
        </div>
      ))}
    </div>
  )
}
