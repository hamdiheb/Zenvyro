import { COUNTRIES } from '../../src/data/countries.js'
import { buildOriginForCountryCode, normalizeCountryCode, ORIGIN_STATUS } from '../../src/services/geoOriginService.js'

describe('normalizeCountryCode', () => {
  it('accepts a known country in any case', () => {
    expect(normalizeCountryCode('ES')).toBe('ES')
    expect(normalizeCountryCode(' gr ')).toBe('GR')
  })

  it('refuses anything that is not a known country', () => {
    for (const value of [undefined, null, '', 'XX', 'T1', 'ZZ', 'ESP', 'E', '../', 42, ['ES'], { code: 'ES' }, '__proto__']) {
      expect(normalizeCountryCode(value)).toBeNull()
    }
  })
})

describe('buildOriginForCountryCode', () => {
  it('describes a known country, with a flag address built from the code (#172)', () => {
    expect(buildOriginForCountryCode('GR')).toEqual({
      status: ORIGIN_STATUS.detected,
      countryCode: 'GR',
      countryName: 'Greece',
      region: 'Europe',
      flagImageUrl: 'https://flagcdn.com/w320/gr.png',
      languages: ['Greek'],
      currencies: [{ code: 'EUR', name: 'Euro', symbol: '€' }],
      detectedAt: expect.any(Date),
    })
  })

  it('keeps the same shape when the country is not known', () => {
    expect(buildOriginForCountryCode(undefined)).toEqual({
      status: ORIGIN_STATUS.unavailable,
      countryCode: null,
      countryName: null,
      region: null,
      flagImageUrl: null,
      languages: [],
      currencies: [],
      detectedAt: expect.any(Date),
    })
  })
})

describe('the country list', () => {
  it('has a name, a region, languages and currencies for every entry', () => {
    const entries = Object.entries(COUNTRIES)
    expect(entries.length).toBeGreaterThan(240)
    for (const [code, country] of entries) {
      expect(code).toMatch(/^[A-Z]{2}$/)
      expect(country.name).not.toBe(code)
      expect(country.region).toEqual(expect.any(String))
      expect(Array.isArray(country.languages)).toBe(true)
      for (const currency of country.currencies) {
        expect(currency).toEqual({ code: expect.stringMatching(/^[A-Z]{3}$/), name: expect.any(String), symbol: expect.any(String) })
      }
    }
  })
})
