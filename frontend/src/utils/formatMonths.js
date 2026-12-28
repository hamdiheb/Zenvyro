import { t } from '../i18n/staffTexts.js'

// 1 -> "1 month", 6 -> "6 months", 24 -> "2 years".
export function formatMonths(months) {
  if (months % 12 === 0) {
    const years = months / 12
    return years === 1 ? t('1 year') : t('{{years}} years', { years })
  }
  return months === 1 ? t('1 month') : t('{{months}} months', { months })
}
