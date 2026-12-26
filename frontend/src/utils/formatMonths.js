// 1 -> "1 month", 6 -> "6 months", 24 -> "2 years".
export function formatMonths(months) {
  const [count, unit] = months % 12 === 0 ? [months / 12, 'year'] : [months, 'month']
  return `${count} ${unit}${count === 1 ? '' : 's'}`
}
