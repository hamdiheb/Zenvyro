import { describe, expect, it } from 'vitest'
import { buildBrandStyle, isBrandColor } from './brandColor.js'

describe('brand colour of the widget (#208)', () => {
  it('uses white text on dark colours and dark text on light ones', () => {
    expect(buildBrandStyle('#0a7d5a')['--color-on-primary']).toBe('#ffffff')
    expect(buildBrandStyle('#f5d90a')['--color-on-primary']).toBe('#14162b')
    expect(buildBrandStyle('#ffffff')['--color-on-primary']).toBe('#14162b')
    expect(buildBrandStyle('#000000')['--color-on-primary']).toBe('#ffffff')
  })

  it('makes the colour used as text dark enough to read on white', () => {
    expect(buildBrandStyle('#f5d90a')['--color-primary-text']).not.toBe('#f5d90a')
    expect(buildBrandStyle('#ffffff')['--color-primary-text']).toMatch(/^#[0-9a-f]{6}$/)
    expect(buildBrandStyle('#0a7d5a')['--color-primary-text']).toBe('#0a7d5a')
  })

  it('sets every colour the widget derives from it, and the bubbles of the business', () => {
    const style = buildBrandStyle('#112233')
    expect(style).toMatchObject({ '--color-primary': '#112233', '--color-bubble-agent': '#112233' })
    expect(Object.values(style).every((value) => /^#[0-9a-f]{6}$/.test(value))).toBe(true)
  })

  it('ignores anything that is not a colour', () => {
    for (const value of [null, undefined, '', 'red', '#fff', '#12345g', 'url(javascript:alert(1))', 5]) {
      expect(buildBrandStyle(value)).toBeNull()
      expect(isBrandColor(value)).toBe(false)
    }
  })
})
