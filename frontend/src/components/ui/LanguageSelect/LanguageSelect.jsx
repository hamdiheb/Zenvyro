import { chooseLanguage, i18n } from '../../../i18n/index.js'
import { t } from '../../../i18n/staffTexts.js'
import { Select } from '../Select'

// Each language in its own words, so people find theirs whatever the app is in now.
const LANGUAGE_OPTIONS = [
  { value: 'en', label: 'English' },
  { value: 'es', label: 'Español' },
  { value: 'ca', label: 'Català' },
]

// Choosing one loads the app again in that language (#220).
export function LanguageSelect({ size = 'medium' }) {
  return <Select label={t('Language')} options={LANGUAGE_OPTIONS} value={i18n.language} onChange={chooseLanguage} size={size} />
}
