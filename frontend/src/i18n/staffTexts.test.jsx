import fileSystem from 'node:fs'
import path from 'node:path'
import { render } from '@testing-library/react'
import typescript from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { i18n } from './index.js'
import catalan from './staff/ca.json'
import serverMessages from './staff/serverMessages.json'
import spanish from './staff/es.json'
import { loadStaffTexts, t, tags } from './staffTexts.js'

// The texts of the staff app and the public pages (#220). The English text in the source is the key, so this reads the
// source: a new t('…') without a Spanish and a Catalan translation fails here, and so does a translation nobody uses.
// serverMessages.json lists the sentences the API sends that staff can see.

const SOURCE_FOLDER = path.resolve(import.meta.dirname, '..')

function listSourceFiles() {
  return fileSystem
    .readdirSync(SOURCE_FOLDER, { recursive: true })
    .filter((name) => /\.jsx?$/.test(name) && !/\.test\./.test(name) && path.basename(name) !== 'staffTexts.js')
    .map((name) => path.join(SOURCE_FOLDER, name))
}

function readTextsInSource() {
  const texts = new Set()
  const notLiteral = []
  for (const file of listSourceFiles()) {
    const code = fileSystem.readFileSync(file, 'utf8')
    if (!code.includes('i18n/staffTexts')) {
      continue
    }
    const sourceFile = typescript.createSourceFile(file, code, typescript.ScriptTarget.Latest, true, typescript.ScriptKind.JSX)
    const visit = (node) => {
      if (typescript.isCallExpression(node) && node.expression.getText(sourceFile) === 't') {
        const [text, values] = node.arguments
        const [, context] = /\bcontext: '(\w+)'/.exec(values?.getText(sourceFile) ?? '') ?? []
        if (typescript.isStringLiteralLike(text)) {
          texts.add(context ? `${text.text}_${context}` : text.text)
        } else {
          notLiteral.push(`${path.relative(SOURCE_FOLDER, file)}: ${node.getText(sourceFile)}`)
        }
      }
      typescript.forEachChild(node, visit)
    }
    visit(sourceFile)
  }
  return { texts, notLiteral }
}

const placeholdersOf = (text) => (text.match(/{{\w+}}|<\/?\w+>/g) ?? []).sort()
const LANGUAGES = [['Spanish', spanish], ['Catalan', catalan]]
const { texts, notLiteral } = readTextsInSource()

afterEach(() => i18n.changeLanguage('en'))

describe('the translations of the staff app', () => {
  it('finds the texts in the source', () => {
    expect(texts.size).toBeGreaterThan(1000)
  })

  // Only the API's error message is looked up by a variable.
  it('uses a plain text in every t(), so it can be found', () => {
    expect(notLiteral.filter((call) => !call.startsWith(path.join('api', 'apiClient.js')))).toEqual([])
  })

  it.each(LANGUAGES)('has every text in %s, and none that is not used', (_name, translations) => {
    const needed = new Set([...texts, ...serverMessages])
    expect([...needed].filter((text) => !translations[text]?.trim())).toEqual([])
    expect(Object.keys(translations).filter((text) => !needed.has(text))).toEqual([])
  })

  it.each(LANGUAGES)('keeps the placeholders and tags in %s', (_name, translations) => {
    for (const [text, translation] of Object.entries(translations)) {
      expect(placeholdersOf(translation), text).toEqual(placeholdersOf(text))
    }
  })
})

describe('t and tags', () => {
  it('fills the placeholders and leaves names as they are', () => {
    expect(t('Open', { context: 'button' })).toBe('Open')
    expect(t('For {{email}}.', { email: 'ana@example.test' })).toBe('For ana@example.test.')
    expect(t('Remove tag {{tag}}', { tag: `R&D: "it's"` })).toBe(`Remove tag R&D: "it's"`)
  })

  it('shows Spanish once it is loaded, and English for a text it does not know', async () => {
    await i18n.changeLanguage('es')
    await loadStaffTexts()
    expect(t('Sign in')).toBe('Iniciar sesión')
    expect(t('Open')).toBe('Abiertas')
    expect(t('Open', { context: 'button' })).toBe('Abrir')
    expect(t('A text: nobody. Translated.')).toBe('A text: nobody. Translated.')
  })

  it('puts an element around the words between tags', () => {
    const { container } = render(<p>{tags('New here? <link>Sign up</link> today.', { link: (words) => <a href="/signup">{words}</a> })}</p>)
    expect(container.innerHTML).toBe('<p>New here? <a href="/signup">Sign up</a> today.</p>')
  })
})
