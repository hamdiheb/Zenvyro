import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { ESLint } from 'eslint'
import { CONVERSATION_MODES } from '../../src/utils/conversationValues.js'
import { canHandBackToAi, canReplyInConversation, canSendUnreviewed } from '../../src/authorization/policies.js'

const backendDirectory = join(import.meta.dirname, '..', '..')
const sourceDirectory = join(backendDirectory, 'src')
const sourceFiles = readdirSync(sourceDirectory, { recursive: true }).filter((name) => name.endsWith('.js'))

describe('import boundaries (#185, eslint.config.js)', () => {
  const eslint = new ESLint({ cwd: backendDirectory })
  async function findBoundaryErrors(filePath, importPath) {
    const [result] = await eslint.lintText(`import '${importPath}'\n`, { filePath: join(sourceDirectory, filePath) })
    return result.messages.filter((message) => message.ruleId === 'no-restricted-imports')
  }

  it.each([
    ['repositories/labelsRepository.js', '../services/labelsService.js'],
    ['services/labelsService.js', '../controllers/labelsController.js'],
    ['services/labelsService.js', '../jobs/replyEmailJob.js'],
    ['services/labelsService.js', '../modules/businessConfig/businessConfigRepository.js'],
    ['modules/businessConfig/businessRulesService.js', '../../controllers/labelsController.js'],
    ['routes/labelsRoutes.js', '../db/databasePool.js'],
    ['enforcement/index.js', '../autopilot/escalationPolicy.js'],
    ['ai/adapters/mockAdapter.js', '../../services/labelsService.js'],
    ['jobs/maintenanceJob.js', '../server.js'],
  ])('%s may not import %s', async (filePath, importPath) => {
    expect(await findBoundaryErrors(filePath, importPath)).not.toEqual([])
  })

  it.each([
    ['services/labelsService.js', '../repositories/labelsRepository.js'],
    ['services/labelsService.js', '../modules/businessConfig/index.js'],
    ['services/labelsService.js', '../jobs/jobRequests.js'],
    ['modules/businessConfig/businessRulesService.js', './businessRulesRepository.js'],
    ['modules/businessConfig/businessRulesService.js', '../../db/databasePool.js'],
  ])('%s may import %s', async (filePath, importPath) => {
    expect(await findBoundaryErrors(filePath, importPath)).toEqual([])
  })

  it('has a rule for every folder', async () => {
    const folders = readdirSync(sourceDirectory, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => entry.name)
    const foldersThatPutThingsTogether = ['bootstrap', 'mcp']
    for (const folder of folders.filter((name) => !foldersThatPutThingsTogether.includes(name))) {
      const configuration = await eslint.calculateConfigForFile(join(sourceDirectory, folder, 'any.js'))
      expect([folder, Boolean(configuration.rules['no-restricted-imports'])]).toEqual([folder, true])
    }
  })
})

it('defines each named value once', () => {
  const filesByDefinition = new Map()
  for (const file of sourceFiles) {
    const definitions = readFileSync(join(sourceDirectory, file), 'utf8').matchAll(/^(?:export )?const ([A-Z][A-Z0-9_]+) = ('[^']*'|\[[^\]]*\])$/gm)
    for (const [, name, value] of definitions) {
      const key = `${name} = ${value}`
      filesByDefinition.set(key, [...(filesByDefinition.get(key) ?? []), file])
    }
  }
  expect([...filesByDefinition].filter(([, files]) => files.length > 1)).toEqual([])
  expect(CONVERSATION_MODES).toEqual(['ai', 'human'])
})

describe('policies', () => {
  const agent = { id: 'agent-1', role: 'agent' }
  const admin = { id: 'admin-1', role: 'admin' }

  it('lets the assignee, any manager, or anyone in an unassigned conversation reply', () => {
    expect(canReplyInConversation(agent, { assigned_agent_id: null })).toBe(true)
    expect(canReplyInConversation(agent, { assigned_agent_id: 'agent-1' })).toBe(true)
    expect(canReplyInConversation(agent, { assigned_agent_id: 'agent-2' })).toBe(false)
    expect(canReplyInConversation(admin, { assigned_agent_id: 'agent-2' })).toBe(true)
  })

  it('follows the hand-back and unreviewed-send settings', () => {
    expect(canHandBackToAi(agent, { handBackPolicy: 'all_staff' })).toBe(true)
    expect(canHandBackToAi(agent, { handBackPolicy: 'managers_only' })).toBe(false)
    expect(canHandBackToAi(admin, { handBackPolicy: 'managers_only' })).toBe(true)
    expect(canSendUnreviewed(admin, { copilotBypassPolicy: 'not_allowed' })).toBe(false)
    expect(canSendUnreviewed(admin, { copilotBypassPolicy: 'managers_only' })).toBe(true)
    expect(canSendUnreviewed(agent, { copilotBypassPolicy: 'managers_only' })).toBe(false)
    expect(canSendUnreviewed(agent, { copilotBypassPolicy: 'all_staff' })).toBe(true)
  })
})
