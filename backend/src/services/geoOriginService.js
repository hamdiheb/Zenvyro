// Describes where a website visitor is, from the country code the hosting provider adds to the request (#154).
// Nothing is looked up over the network and the visitor's IP address is not used.
import { COUNTRIES } from '../data/countries.js'

export const ORIGIN_STATUS = Object.freeze({
  notAttempted: 'not_attempted',
  detected: 'detected',
  unavailable: 'unavailable',
})

const COUNTRY_CODE_PATTERN = /^[A-Z]{2}$/
const FLAG_IMAGE_BASE_URL = 'https://flagcdn.com/w320'

// The code when it is a country we know, otherwise null. The value comes from the request, so it is not trusted:
// it may be missing, repeated, invented, or a provider's own code such as XX (unknown) or T1 (Tor).
export function normalizeCountryCode(rawCountryCode) {
  if (typeof rawCountryCode !== 'string') {
    return null
  }
  const countryCode = rawCountryCode.trim().toUpperCase()
  return COUNTRY_CODE_PATTERN.test(countryCode) && Object.hasOwn(COUNTRIES, countryCode) ? countryCode : null
}

// Shape is always the same, and the status says whether the country is known.
// The flag address is built from the checked code, so only flagcdn.com addresses are ever stored (#172).
export function buildOriginForCountryCode(rawCountryCode) {
  const countryCode = normalizeCountryCode(rawCountryCode)
  const country = countryCode ? COUNTRIES[countryCode] : null
  return {
    status: country ? ORIGIN_STATUS.detected : ORIGIN_STATUS.unavailable,
    countryCode,
    countryName: country?.name ?? null,
    region: country?.region ?? null,
    flagImageUrl: country ? `${FLAG_IMAGE_BASE_URL}/${countryCode.toLowerCase()}.png` : null,
    languages: country?.languages ?? [],
    currencies: country?.currencies ?? [],
    detectedAt: new Date(),
  }
}
