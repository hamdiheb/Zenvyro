import { Buffer } from 'node:buffer'

// The one place that decides which new passwords are accepted (#162). Used wherever a password is set.
//
// Passwords that already exist are only checked for a rough length (isPossiblePassword), never against these rules:
// someone who chose theirs before the rules must still be able to sign in and change it.
const PASSWORD_MINIMUM_LENGTH = 8
// bcrypt only uses the first 72 bytes. Letters like "é" take 2 bytes and emoji 4, so characters are not enough.
const PASSWORD_MAXIMUM_BYTES = 72
const POSSIBLE_PASSWORD_MAXIMUM_LENGTH = 72

const TOO_SHORT_MESSAGE = 'Password must be at least 8 characters.'
const TOO_LONG_MESSAGE = 'Password is too long. Use at most 72 characters, fewer with accents or emoji.'
const TOO_COMMON_MESSAGE = 'This password is too common and easy to guess. Choose another one.'

// Words at the top of every leaked password list. They are compared after normalizing, so "P@ssw0rd2024!" is
// caught by "password". A password that only contains one of them among other words is fine.
const COMMON_WORDS = new Set(
  `password passwort passw contrasena contrasenya motdepasse secret letmein welcome bienvenido benvingut admin
  administrator administrador root user usuario guest invitado test testing tester demo default changeme login signin
  master superman batman pokemon starwars dragon monkey shadow sunshine princess princesa football futbol baseball
  basketball soccer hockey liverpool chelsea arsenal barcelona realmadrid iloveyou teamo tequiero loveyou lovely
  flower chocolate cookie computer internet samsung google facebook instagram whatsapp microsoft windows apple iphone
  android whatever trustno freedom michael jennifer jessica charlie jordan michelle daniel ashley nicole andrew
  matthew joshua thomas robert william george anthony alexander alejandro maria carlos killer hunter ranger tigger
  buster soccer cheese summer winter spring autumn verano invierno january december monday friday company business
  zenvyro support soporte qwerty qwertyuiop qwertyui qwertz azerty azertyuiop asdfgh asdfghjkl asdfasdf zxcvbn
  zxcvbnm qazwsx qazwsxedc qweasd qweasdzxc qwerasdf abcdef abcdefg abcdefgh abcdefghi abc abcd aaa access
  passwordpassword mypassword newpassword yourpassword thepassword adminadmin testtest qwertyqwerty`.split(/\s+/),
)
const COMMON_EXACT = new Set(['1q2w3e4r', '1q2w3e4r5t', '1qaz2wsx', '1qaz2wsx3edc', 'q1w2e3r4', 'q1w2e3r4t5', 'zaq12wsx', '!qaz2wsx', 'a1b2c3d4', '1a2b3c4d'])
const LOOKALIKES = { 0: 'o', 1: 'i', 3: 'e', 4: 'a', 5: 's', 7: 't', '@': 'a', ['$']: 's', '!': 'i' }

// A few digits and signs around a word do not make it hard to guess: they are cut before the letters are compared.
// A long number does ("maria-8273645182"), so then the word does not count.
const IGNORED_EXTRA_CHARACTERS = 6

function normalizeWord(password) {
  const core = password
    .normalize('NFD')
    .replace(/\p{Mark}/gu, '')
    .toLowerCase()
    .replace(/^[^\p{Letter}@$]+|[^\p{Letter}]+$/gu, '')
  if (password.length - core.length > IGNORED_EXTRA_CHARACTERS) {
    return ''
  }
  return core.replace(/[013457@$!]/g, (character) => LOOKALIKES[character]).replace(/[^\p{Letter}]/gu, '')
}

// "aaaaaaaa", "12121212", "20242024": one short piece repeated.
function isRepeatedPiece(password) {
  return /^(.{1,4})\1+$/su.test(password)
}

// "12345678", "87654321", "0123456789": digits that count up or down.
function isDigitRun(password) {
  return '01234567890123456789'.includes(password) || '98765432109876543210'.includes(password)
}

export function isCommonPassword(password) {
  const lowerCase = password.toLowerCase()
  return isRepeatedPiece(lowerCase) || isDigitRun(lowerCase) || COMMON_EXACT.has(lowerCase) || COMMON_WORDS.has(normalizeWord(password))
}

// The message to show for a password someone wants to set, or null when it is fine.
export function findNewPasswordProblem(password) {
  if (password.length < PASSWORD_MINIMUM_LENGTH) {
    return TOO_SHORT_MESSAGE
  }
  if (Buffer.byteLength(password, 'utf8') > PASSWORD_MAXIMUM_BYTES) {
    return TOO_LONG_MESSAGE
  }
  return isCommonPassword(password) ? TOO_COMMON_MESSAGE : null
}

// Whether a typed password could belong to an existing account. False saves a slow hash.
export function isPossiblePassword(password) {
  return password.length > 0 && password.length <= POSSIBLE_PASSWORD_MAXIMUM_LENGTH
}
