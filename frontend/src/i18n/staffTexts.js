import { DEFAULT_LANGUAGE, i18n } from './index.js'

// The texts of the staff app and the public pages (#220). The English text is the key:
//   t('Invite teammate')
//   t('For {{email}}.', { email })
// Spanish and Catalan are in ./staff/es.json and ca.json, { English text: translation }. A text without a translation
// shows in English, and staffTexts.test.js fails until every t('…') in the source has one.
//
// When one English word needs two translations, say which with a context: t('Open', { context: 'button' }) has the key
// "Open_button".
//
// Call it anywhere, also for constants at the top of a file: main.jsx loads the translations before it loads a page,
// and choosing another language reloads the app. The chat widget has its own texts (locales/*.json), because it
// follows the website's language and its visitors should not download these.
const NAMESPACE = 'staff'
const LOADERS = { es: () => import('./staff/es.json'), ca: () => import('./staff/ca.json') }

/**
 * @param {string} text the English text
 * @param {Record<string, unknown>} [values] what goes in the {{placeholders}}
 * @returns {string}
 */
export function t(text, values) {
  return i18n.t(text, { ...values, ns: NAMESPACE, keySeparator: false, nsSeparator: false })
}

// For a sentence with a link or bold words in it: tags(t('New here? <link>Sign up</link>'), { link: (words) => <Link …>{words}</Link> })
/**
 * @param {string} text
 * @param {Record<string, (words: string) => import('react').ReactElement>} renderers
 */
export function tags(text, renderers) {
  return text.split(/(<\w+>.*?<\/\w+>)/).map((part) => {
    const [, name, words] = /^<(\w+)>(.*)<\/\1>$/.exec(part) ?? []
    return name && renderers[name] ? { ...renderers[name](words), key: part } : part
  })
}

export async function loadStaffTexts(language = i18n.language) {
  if (language === DEFAULT_LANGUAGE || !LOADERS[language] || i18n.hasResourceBundle(language, NAMESPACE)) {
    return
  }
  try {
    const { default: texts } = await LOADERS[language]()
    i18n.addResourceBundle(language, NAMESPACE, texts)
  } catch {
    // The file could not be downloaded: the app works in English.
  }
}
