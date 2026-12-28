import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

// Business code reaches the AI provider only through src/ai/aiClient.js (completeJson).
function listSourceFiles(directory) {
  return readdirSync(directory).flatMap((entry) => {
    const path = join(directory, entry)
    return statSync(path).isDirectory() ? listSourceFiles(path) : path.endsWith('.js') ? [path] : []
  })
}

test('no module outside src/ai imports an AI adapter or the client factory', () => {
  const sourceDirectory = join(import.meta.dirname, '..', '..', 'src')
  const offenders = listSourceFiles(sourceDirectory)
    .filter((path) => !relative(sourceDirectory, path).startsWith(`ai${sep}`))
    .filter((path) => /ai\/(adapters\/|createAiClient|decorators\/)/.test(readFileSync(path, 'utf8')))
    .map((path) => relative(sourceDirectory, path))
  expect(offenders).toEqual([])
})
