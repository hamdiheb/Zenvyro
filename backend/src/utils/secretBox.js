import { createCipheriv, createDecipheriv, randomBytes } from 'node:crypto'

// Encrypts a short secret (a third-party access token) for the database: AES-256-GCM, a new random IV each time.
// Stored form: "v1.<initVector>.<tag>.<ciphertext>", each part base64url. The key is 32 bytes, given as base64.
const VERSION = 'v1'
const KEY_BYTES = 32

export function parseEncryptionKey(base64Key) {
  const key = Buffer.from(String(base64Key ?? ''), 'base64')
  if (key.length !== KEY_BYTES) {
    throw new Error('The encryption key must be 32 bytes written in base64 (for example: openssl rand -base64 32).')
  }
  return key
}

export function encryptSecret(plainText, key) {
  const initVector = randomBytes(12)
  const cipher = createCipheriv('aes-256-gcm', key, initVector)
  const encrypted = Buffer.concat([cipher.update(String(plainText), 'utf8'), cipher.final()])
  return [VERSION, initVector.toString('base64url'), cipher.getAuthTag().toString('base64url'), encrypted.toString('base64url')].join('.')
}

// Throws when the text was changed or the key is not the one that encrypted it.
export function decryptSecret(storedText, key) {
  const [version, initVector, tag, encrypted] = String(storedText).split('.')
  if (version !== VERSION || !initVector || !tag || !encrypted) {
    throw new Error('The stored secret has an unknown format.')
  }
  const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(initVector, 'base64url'))
  decipher.setAuthTag(Buffer.from(tag, 'base64url'))
  return Buffer.concat([decipher.update(Buffer.from(encrypted, 'base64url')), decipher.final()]).toString('utf8')
}
