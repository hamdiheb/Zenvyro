// Turns what an agent types in the inbox search into SQL parameters (#223).

// For ILIKE: the text anywhere, with its own % _ and \ taken literally.
export function buildContainsPattern(searchText) {
  return `%${searchText.replace(/[\\%_]/g, '\\$&')}%`
}

// For to_tsquery: every word must be in the message, and each may be only the beginning of one ("ship spa" finds
// "Do you ship to Spain?"). Quoted, so operators such as & | ! ( ) : in the text are never read as a query.
export function buildWordPrefixQuery(searchText) {
  return searchText
    .split(/\s+/)
    .filter(Boolean)
    .map((word) => `'${word.replace(/\\/g, '\\\\').replace(/'/g, "''")}':*`)
    .join(' & ')
}
