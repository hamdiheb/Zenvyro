import { buildContainsPattern, buildWordPrefixQuery } from '../../src/utils/conversationSearch.js'

describe('inbox search text (#223)', () => {
  it('takes the signs of LIKE literally', () => {
    expect(buildContainsPattern('100%_\\')).toBe('%100\\%\\_\\\\%')
  })

  it('quotes every word, so no sign is read as an operator', () => {
    expect(buildWordPrefixQuery('  ship   spa ')).toBe("'ship':* & 'spa':*")
    expect(buildWordPrefixQuery("don't | !a:*")).toBe("'don''t':* & '|':* & '!a:*':*")
    expect(buildWordPrefixQuery('a\\')).toBe("'a\\\\':*")
  })
})
