import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

// The 6-digit codes of authenticator apps (#162): TOTP, RFC 6238, with the settings every app supports
// (SHA-1, 30 seconds, 6 digits).
const STEP_SECONDS = 30
const DIGIT_COUNT = 6
const SECRET_BYTES = 20
// One step earlier or later is accepted, for a phone whose clock is a little off.
const ACCEPTED_STEP_DRIFT = 1
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'

export function encodeBase32(buffer) {
  let bits = ''
  for (const byte of buffer) {
    bits += byte.toString(2).padStart(8, '0')
  }
  return (bits.match(/.{1,5}/g) ?? []).map((chunk) => BASE32_ALPHABET[Number.parseInt(chunk.padEnd(5, '0'), 2)]).join('')
}

function decodeBase32(text) {
  const bits = [...text].map((character) => BASE32_ALPHABET.indexOf(character).toString(2).padStart(5, '0')).join('')
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => Number.parseInt(byte, 2)))
}

export function generateTimeBasedSecret() {
  return encodeBase32(randomBytes(SECRET_BYTES))
}

export function readTimeStep(milliseconds = Date.now()) {
  return Math.floor(milliseconds / 1000 / STEP_SECONDS)
}

export function computeTimeBasedCode(secret, step) {
  const counter = Buffer.alloc(8)
  counter.writeBigUInt64BE(BigInt(step))
  const digest = createHmac('sha1', decodeBase32(secret)).update(counter).digest()
  const offset = digest[digest.length - 1] & 0x0f
  const value = (digest.readUInt32BE(offset) & 0x7fffffff) % 10 ** DIGIT_COUNT
  return String(value).padStart(DIGIT_COUNT, '0')
}

// The time step this code belongs to, or null when it is wrong. The caller refuses a step that was used before.
export function findMatchingTimeStep(secret, code, milliseconds = Date.now()) {
  if (!/^\d{6}$/.test(code)) {
    return null
  }
  const currentStep = readTimeStep(milliseconds)
  for (let step = currentStep - ACCEPTED_STEP_DRIFT; step <= currentStep + ACCEPTED_STEP_DRIFT; step += 1) {
    if (timingSafeEqual(Buffer.from(computeTimeBasedCode(secret, step)), Buffer.from(code))) {
      return step
    }
  }
  return null
}

// What the QR code holds. Apps show it as "Zenvyro (email)".
export function buildAuthenticatorUri({ secret, accountName, issuer = 'Zenvyro' }) {
  return `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}`
}
