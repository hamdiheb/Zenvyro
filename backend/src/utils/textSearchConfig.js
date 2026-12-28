// The Postgres text search configuration for an article language (#219): stemming and stop words of that language.
// Mirrors the SQL function knowledge_search_config (migration 042), which builds the stored search vector. The test
// tests/multilingual.test.js checks that the two agree. A language that is not here uses 'simple' (no stemming), so
// an article in any language is still found by its exact words.
export const SEARCH_CONFIG_BY_LANGUAGE = Object.freeze({
  'ca': 'catalan',
  'da': 'danish',
  'de': 'german',
  'el': 'greek',
  'en': 'english',
  'es': 'spanish',
  'fi': 'finnish',
  'fr': 'french',
  'hu': 'hungarian',
  'id': 'indonesian',
  'it': 'italian',
  'nl': 'dutch',
  'no': 'norwegian',
  'pt': 'portuguese',
  'ro': 'romanian',
  'ru': 'russian',
  'sv': 'swedish',
  'tr': 'turkish',
})
export const FALLBACK_SEARCH_CONFIG = 'simple'

export function searchConfigForLanguage(language) {
  return SEARCH_CONFIG_BY_LANGUAGE[language] ?? FALLBACK_SEARCH_CONFIG
}

// SQL for "the article matches this websearch query, read with the article's own language", and its rank. The query
// is read once per language (a few constants, never user text), so the stored vectors and their GIN index are used.
// queryReference is a parameter such as '$2'.
export function buildLanguageAwareSearchSql({ queryReference, languageColumn = 'language', vectorColumn = 'search_vector' }) {
  const entries = Object.entries(SEARCH_CONFIG_BY_LANGUAGE)
  const matches = entries.map(
    ([language, config]) =>
      `(${languageColumn} = '${language}' AND ${vectorColumn} @@ websearch_to_tsquery('${config}', ${queryReference}))`,
  )
  const knownLanguages = entries.map(([language]) => `'${language}'`).join(', ')
  matches.push(
    `(${languageColumn} NOT IN (${knownLanguages}) AND ${vectorColumn} @@ websearch_to_tsquery('${FALLBACK_SEARCH_CONFIG}', ${queryReference}))`,
  )
  const rankCases = entries.map(
    ([language, config]) => `WHEN '${language}' THEN ts_rank(${vectorColumn}, websearch_to_tsquery('${config}', ${queryReference}))`,
  )
  return {
    matchSql: `(${matches.join(' OR ')})`,
    rankSql: `(CASE ${languageColumn} ${rankCases.join(' ')} ELSE ts_rank(${vectorColumn}, websearch_to_tsquery('${FALLBACK_SEARCH_CONFIG}', ${queryReference})) END)`,
  }
}
