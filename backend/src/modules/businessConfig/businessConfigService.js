import { pool } from '../../db/databasePool.js'
import { recordAuditEvent } from '../../services/auditLogService.js'
import { requireVerifiedWorkspace } from '../../services/emailVerificationService.js'
import { runInTransaction } from '../../db/runInTransaction.js'
import { ConflictError, NotFoundError } from '../../shared/errors.js'
import { DEFAULT_AI_SETTINGS } from './businessConfigValues.js'
import { configSnapshotCache } from './configSnapshotCache.js'
import {
  findAiSettingsForBusiness,
  upsertAiSettings,
  lockBusinessForConfigChange,
  insertConfigVersion,
  setActiveConfigVersion,
  findConfigVersionForBusiness,
  findActiveConfigVersionId,
  findConfigVersionsForBusiness,
} from './businessConfigRepository.js'
import { findRulesForBusiness, replaceRulesForBusiness } from './businessRulesRepository.js'
import { BUSINESS_NOT_FOUND_MESSAGE } from '../../shared/messages.js'

export function toPublicAiSettings(settingsRow) {
  if (!settingsRow) {
    return { ...DEFAULT_AI_SETTINGS, escalationRules: [], updatedAt: null }
  }
  return {
    brandVoiceGuidelines: settingsRow.brand_voice_guidelines,
    aiInstructions: settingsRow.ai_instructions,
    escalationRules: settingsRow.escalation_rules,
    defaultMode: settingsRow.default_mode,
    copilotBypassPolicy: settingsRow.copilot_bypass_policy,
    modelTier: settingsRow.model_tier,
    handBackPolicy: settingsRow.hand_back_policy,
    updatedAt: settingsRow.updated_at,
  }
}

// The settings that decide what staff and the AI may do in a conversation. Reads the saved settings, not the active
// version, so call it with the transaction client of the change it guards.
export async function readAiPolicies(databaseExecutor, { businessId }) {
  const { defaultMode, handBackPolicy, copilotBypassPolicy } = toPublicAiSettings(
    await findAiSettingsForBusiness(databaseExecutor, { businessId }),
  )
  return { defaultMode, handBackPolicy, copilotBypassPolicy }
}

export function toPublicRule(ruleRow) {
  return {
    id: ruleRow.id,
    title: ruleRow.title,
    description: ruleRow.description,
    severity: ruleRow.severity,
    isEnabled: ruleRow.is_enabled,
    createdAt: ruleRow.created_at,
    updatedAt: ruleRow.updated_at,
  }
}

function toPublicVersion(versionRow) {
  return {
    id: versionRow.id,
    versionNumber: versionRow.version_number,
    snapshot: versionRow.snapshot,
    createdByUserId: versionRow.created_by_user_id,
    createdAt: versionRow.created_at,
  }
}

// The compiled configuration an AI call reads: the settings and every rule, as they are at this moment.
// Timestamps are left out, so the snapshot holds only what can change an AI output. Knowledge articles are not
// part of it: ai_runs records the article ids a run retrieved. The SQL that backfills version 1 in
// db/migrations/009_business_config.sql builds the same shape.
function compileSnapshot({ settingsRow, ruleRows }) {
  const publicSettings = toPublicAiSettings(settingsRow)
  return {
    settings: {
      brandVoiceGuidelines: publicSettings.brandVoiceGuidelines,
      aiInstructions: publicSettings.aiInstructions,
      escalationRules: publicSettings.escalationRules,
      defaultMode: publicSettings.defaultMode,
      copilotBypassPolicy: publicSettings.copilotBypassPolicy,
      modelTier: publicSettings.modelTier,
      handBackPolicy: publicSettings.handBackPolicy,
    },
    rules: ruleRows.map((ruleRow) => ({
      id: ruleRow.id,
      title: ruleRow.title,
      description: ruleRow.description,
      severity: ruleRow.severity,
      isEnabled: ruleRow.is_enabled,
    })),
  }
}

// Writes a new immutable version from the current settings and rules, and makes it the active one.
// Runs inside the caller's transaction, after the caller's change, so the snapshot includes that change.
export async function writeNewConfigVersion(transactionClient, { businessId, createdByUserId }) {
  const settingsRow = await findAiSettingsForBusiness(transactionClient, { businessId })
  const ruleRows = await findRulesForBusiness(transactionClient, { businessId })
  const versionRow = await insertConfigVersion(transactionClient, {
    businessId,
    snapshot: compileSnapshot({ settingsRow, ruleRows }),
    createdByUserId,
  })
  await setActiveConfigVersion(transactionClient, { businessId, configVersionId: versionRow.id })
  return versionRow
}

// Runs applyChange and then writes a new version, in one transaction: either both are saved or neither is.
// The business row is locked first, so concurrent saves are numbered one after the other.
// A change that throws (not found, invalid) writes no version.
export async function saveConfigChange({ businessId, staffUserId, applyChange }) {
  return runInTransaction(async (client) => {
    const isBusinessFound = await lockBusinessForConfigChange(client, { businessId })
    if (!isBusinessFound) {
      throw new NotFoundError(BUSINESS_NOT_FOUND_MESSAGE)
    }
    const changeResult = await applyChange(client)
    const versionRow = await writeNewConfigVersion(client, { businessId, createdByUserId: staffUserId })
    return { changeResult, versionRow }
  })
}

// Creates the settings row (all defaults) and version 1 for a new business. Runs inside the sign-up transaction.
export async function createInitialConfigForBusiness(transactionClient, { businessId, createdByUserId }) {
  await upsertAiSettings(transactionClient, { businessId, settings: DEFAULT_AI_SETTINGS })
  return writeNewConfigVersion(transactionClient, { businessId, createdByUserId })
}

export async function getAiSettingsForBusiness({ businessId }) {
  const settingsRow = await findAiSettingsForBusiness(pool, { businessId })
  return toPublicAiSettings(settingsRow)
}

export const AI_SETTINGS_CONFLICT_MESSAGE =
  'Someone else saved the AI settings after you opened them. Reload to see their changes, then make yours again.'

// The API sends dates with millisecond precision; Postgres keeps microseconds. Within a millisecond is the same save.
function isSameSave(storedUpdatedAt, baseUpdatedAt) {
  return Math.abs(new Date(storedUpdatedAt).getTime() - baseUpdatedAt.getTime()) < 1
}

// Replaces every setting and writes a new config version. AI as the default mode needs a verified workspace (#205).
// baseUpdatedAt (#194): when given and someone saved since, nothing is written and the answer is 409. The check
// runs under the business row lock that saveConfigChange takes, so two saves cannot both pass it.
export async function replaceAiSettingsForBusiness({ businessId, staffUserId, settings }) {
  const { baseUpdatedAt = null, ...newSettings } = settings
  if (newSettings.defaultMode === 'ai') {
    await requireVerifiedWorkspace(pool, { businessId })
  }
  const { changeResult, versionRow } = await saveConfigChange({
    businessId,
    staffUserId,
    applyChange: async (client) => {
      if (baseUpdatedAt) {
        const currentRow = await findAiSettingsForBusiness(client, { businessId })
        if (currentRow && !isSameSave(currentRow.updated_at, baseUpdatedAt)) {
          throw new ConflictError(AI_SETTINGS_CONFLICT_MESSAGE)
        }
      }
      const savedRow = await upsertAiSettings(client, { businessId, settings: newSettings })
      await recordAuditEvent(client, {
        businessId,
        actorUserId: staffUserId,
        action: 'ai.settings_changed',
        targetType: 'ai_settings',
        targetId: businessId,
      })
      return savedRow
    },
  })
  return {
    settings: toPublicAiSettings(changeResult),
    configVersion: { id: versionRow.id, versionNumber: versionRow.version_number },
  }
}

const VERSION_NOT_FOUND_MESSAGE = 'Version not found.'
export const VERSION_ALREADY_ACTIVE_MESSAGE = 'This version is already the one in use.'

// Puts the settings and rules of an old version back (#234). History is never rewritten: the result is a new version.
// A version saved before the hand-back policy existed (#43) does not name one, so the current policy stays.
// Like saving the settings, a version with AI as the default mode needs a verified workspace (#205).
export async function restoreConfigVersionForBusiness({ businessId, staffUserId, configVersionId }) {
  const oldVersion = await getConfigVersionForBusiness({ businessId, configVersionId })
  if (!oldVersion) {
    throw new NotFoundError(VERSION_NOT_FOUND_MESSAGE)
  }
  const { settings, rules } = oldVersion.snapshot
  if (settings.defaultMode === 'ai') {
    await requireVerifiedWorkspace(pool, { businessId })
  }
  const { versionRow } = await saveConfigChange({
    businessId,
    staffUserId,
    applyChange: async (client) => {
      if ((await findActiveConfigVersionId(client, { businessId })) === configVersionId) {
        throw new ConflictError(VERSION_ALREADY_ACTIVE_MESSAGE)
      }
      await upsertAiSettings(client, { businessId, settings })
      await replaceRulesForBusiness(client, { businessId, rules })
      await recordAuditEvent(client, {
        businessId,
        actorUserId: staffUserId,
        action: 'ai.settings_restored',
        targetType: 'ai_settings',
        targetId: businessId,
        details: { restoredVersionNumber: oldVersion.versionNumber },
      })
    },
  })
  return { ...toPublicVersion(versionRow), isActive: true }
}

export async function listConfigVersionsForBusiness({ businessId, limit }) {
  const versionRows = await findConfigVersionsForBusiness(pool, { businessId, limit })
  return versionRows.map((versionRow) => ({ ...toPublicVersion(versionRow), isActive: versionRow.is_active }))
}

// Returns one version's snapshot, from the cache when possible. The cache key is the version id and the entry
// remembers its business, so one business can never read another's snapshot through the cache.
export async function getConfigVersionForBusiness({ businessId, configVersionId }) {
  const cachedEntry = configSnapshotCache.get(configVersionId)
  if (cachedEntry !== undefined) {
    return cachedEntry.businessId === businessId ? cachedEntry.version : null
  }
  const versionRow = await findConfigVersionForBusiness(pool, { businessId, configVersionId })
  if (!versionRow) {
    return null
  }
  return cacheVersion(versionRow)
}

// The configuration the business uses now, or null for a business that has none yet (created without sign-up).
// Looking up the active version id is one cheap indexed read; the snapshot itself comes from the cache.
export async function getActiveConfigForBusiness({ businessId }) {
  const configVersionId = await findActiveConfigVersionId(pool, { businessId })
  return configVersionId ? getConfigVersionForBusiness({ businessId, configVersionId }) : null
}

function cacheVersion(versionRow) {
  const version = toPublicVersion(versionRow)
  configSnapshotCache.set(versionRow.id, { businessId: versionRow.business_id, version })
  return version
}
