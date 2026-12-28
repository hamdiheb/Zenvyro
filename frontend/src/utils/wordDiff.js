// A word-level diff for the Copilot review: which words the suggestion removed and which it added.
// Longest common subsequence over words; replies are at most 5000 characters, so this stays small.
// Capitals are ignored unless isCaseSensitive is true.
// Returns [{ type: 'same' | 'removed' | 'added', text }], with neighbouring parts of one type merged.
function splitIntoWords(text) {
  return text.split(/\s+/).filter(Boolean)
}

export function computeWordDiff(originalText, suggestedText, { isCaseSensitive = false } = {}) {
  const normaliseWord = (word) => (isCaseSensitive ? word : word.toLowerCase())
  const originalWords = splitIntoWords(originalText || '')
  const suggestedWords = splitIntoWords(suggestedText || '')
  const originalCount = originalWords.length
  const suggestedCount = suggestedWords.length

  // commonLengths[row][column] = LCS length of originalWords[row..] and suggestedWords[column..].
  const commonLengths = Array.from({ length: originalCount + 1 }, () => new Array(suggestedCount + 1).fill(0))
  for (let row = originalCount - 1; row >= 0; row -= 1) {
    for (let column = suggestedCount - 1; column >= 0; column -= 1) {
      commonLengths[row][column] =
        normaliseWord(originalWords[row]) === normaliseWord(suggestedWords[column])
          ? commonLengths[row + 1][column + 1] + 1
          : Math.max(commonLengths[row + 1][column], commonLengths[row][column + 1])
    }
  }

  const diffParts = []
  const pushWord = (type, word) => {
    const lastPart = diffParts[diffParts.length - 1]
    if (lastPart && lastPart.type === type) {
      lastPart.text = `${lastPart.text} ${word}`
    } else {
      diffParts.push({ type, text: word })
    }
  }

  let row = 0
  let column = 0
  while (row < originalCount && column < suggestedCount) {
    if (normaliseWord(originalWords[row]) === normaliseWord(suggestedWords[column])) {
      pushWord('same', suggestedWords[column])
      row += 1
      column += 1
    } else if (commonLengths[row + 1][column] >= commonLengths[row][column + 1]) {
      pushWord('removed', originalWords[row])
      row += 1
    } else {
      pushWord('added', suggestedWords[column])
      column += 1
    }
  }
  while (row < originalCount) {
    pushWord('removed', originalWords[row])
    row += 1
  }
  while (column < suggestedCount) {
    pushWord('added', suggestedWords[column])
    column += 1
  }
  return diffParts
}
