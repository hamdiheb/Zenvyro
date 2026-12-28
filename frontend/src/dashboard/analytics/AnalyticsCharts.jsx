import { t } from '../../i18n/staffTexts.js'
import { formatCount } from '../../utils/durationFormatting.js'
import { formatEuropeanDate } from '../../utils/dateFormatting.js'
import styles from './AnalyticsCharts.module.css'

const CHART_WIDTH = 600
const CHART_HEIGHT = 140

// Bars per day. series: [{ key, label, className }], days: [{ day, [key]: number }]. A table for screen readers holds
// the same numbers, because a picture of bars has no values.
export function DailyBars({ title, days, series }) {
  const maximum = Math.max(1, ...days.flatMap((day) => series.map((item) => day[item.key])))
  const slot = CHART_WIDTH / Math.max(days.length, 1)
  const barWidth = Math.max(1, (slot - 2) / series.length)
  const hasData = days.some((day) => series.some((item) => day[item.key] > 0))
  return (
    <figure className={styles.figure}>
      <figcaption className={styles.caption}>
        <span className={styles.title}>{title}</span>
        <span className={styles.legend}>
          {series.map((item) => (
            <span key={item.key} className={styles.legendItem}>
              <span className={`${styles.swatch} ${styles[item.className]}`} aria-hidden="true" />
              {item.label}
            </span>
          ))}
        </span>
      </figcaption>
      {hasData ? (
        <>
          <svg className={styles.chart} viewBox={`0 0 ${CHART_WIDTH} ${CHART_HEIGHT}`} preserveAspectRatio="none" aria-hidden="true" focusable="false">
            {days.map((day, dayIndex) =>
              series.map((item, seriesIndex) => {
                const height = (day[item.key] / maximum) * (CHART_HEIGHT - 4)
                return (
                  <rect
                    key={`${day.day}-${item.key}`}
                    className={styles[item.className]}
                    x={dayIndex * slot + 1 + seriesIndex * barWidth}
                    y={CHART_HEIGHT - height}
                    width={barWidth}
                    height={height}
                  >
                    <title>{`${formatEuropeanDate(day.day)}: ${formatCount(day[item.key])} ${item.label.toLowerCase()}`}</title>
                  </rect>
                )
              }),
            )}
          </svg>
          <div className={styles.axis} aria-hidden="true">
            <span>{formatEuropeanDate(days[0].day)}</span>
            <span>{t('peak {{maximum}} a day', { maximum: formatCount(maximum) })}</span>
            <span>{formatEuropeanDate(days.at(-1).day)}</span>
          </div>
          <table className={styles.hiddenTable}>
            <caption>{title}</caption>
            <thead>
              <tr>
                <th scope="col">{t('Day')}</th>
                {series.map((item) => (
                  <th key={item.key} scope="col">{item.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {days.map((day) => (
                <tr key={day.day}>
                  <th scope="row">{formatEuropeanDate(day.day)}</th>
                  {series.map((item) => (
                    <td key={item.key}>{day[item.key]}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </>
      ) : (
        <p className={styles.empty}>{t('Nothing in these days.')}</p>
      )}
    </figure>
  )
}

// A list of counts as horizontal bars, biggest first. rows: [{ key, label, total }]. Every row shows its number.
export function BarList({ title, rows, emptyText }) {
  const maximum = Math.max(1, ...rows.map((row) => row.total))
  return (
    <section className={styles.figure} aria-label={title}>
      <h3 className={styles.title}>{title}</h3>
      {rows.length === 0 ? (
        <p className={styles.empty}>{emptyText}</p>
      ) : (
        <ul className={styles.barList}>
          {rows.map((row) => (
            <li key={row.key} className={styles.barRow}>
              <span className={styles.barLabel}>{row.label}</span>
              <span className={styles.barTrack} aria-hidden="true">
                <span className={styles.barFill} style={{ width: `${(row.total / maximum) * 100}%` }} />
              </span>
              <span className={styles.barValue}>{formatCount(row.total)}</span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}

export function StatTile({ label, value, note }) {
  return (
    <div className={styles.tile}>
      <span className={styles.tileLabel}>{label}</span>
      <span className={styles.tileValue}>{value}</span>
      {note && <span className={styles.tileNote}>{note}</span>}
    </div>
  )
}
