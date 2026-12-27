import i18next from 'i18next'
import { initReactI18next } from 'react-i18next'
import catalan from './locales/ca.json'
import english from './locales/en.json'
import spanish from './locales/es.json'

// The languages of the app (#220). English is the fallback for any key a language does not have yet.
export const SUPPORTED_LANGUAGES = ['en', 'es', 'ca']
export const DEFAULT_LANGUAGE = 'en'
// The locale each language uses for the names of days and months. Numeric dates are DD/MM/YYYY in every language:
// see utils/dateFormatting.js.
const INTL_LOCALES = { en: 'en-GB', es: 'es-ES', ca: 'ca-ES' }

// The first supported language among the candidates ("es-ES" gives es), English when there is none.
export function pickLanguage(candidates) {
  for (const candidate of candidates) {
    const base = typeof candidate === 'string' ? candidate.trim().toLowerCase().split(/[-_]/)[0] : ''
    if (SUPPORTED_LANGUAGES.includes(base)) {
      return base
    }
  }
  return DEFAULT_LANGUAGE
}

function readBrowserLanguages() {
  return typeof navigator === 'undefined' ? [] : [...(navigator.languages ?? []), navigator.language]
}

// The chat widget (/widget) takes the language of the website that embeds it (data-language on the embed code, passed as
// ?lang=), then the visitor's browser. The rest of the app takes the browser's language.
function readInitialLanguage() {
  const isWidgetPage = typeof window !== 'undefined' && window.location.pathname.startsWith('/widget')
  const requested = isWidgetPage ? new URLSearchParams(window.location.search).get('lang') : null
  return pickLanguage([requested, ...readBrowserLanguages()])
}

i18next.use(initReactI18next).init({
  resources: { en: { translation: english }, es: { translation: spanish }, ca: { translation: catalan } },
  lng: readInitialLanguage(),
  fallbackLng: DEFAULT_LANGUAGE,
  supportedLngs: SUPPORTED_LANGUAGES,
  interpolation: { escapeValue: false },
  returnNull: false,
})

export const i18n = i18next

export function getIntlLocale() {
  return INTL_LOCALES[i18next.language] ?? INTL_LOCALES[DEFAULT_LANGUAGE]
}
