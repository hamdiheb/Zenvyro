import { pool } from '../db/databasePool.js'
import { requireVerifiedWorkspace } from './emailVerificationService.js'
import { runInTransaction } from '../db/runInTransaction.js'
import { ApplicationError } from '../utils/applicationError.js'
import { DEFAULT_AI_SETTINGS } from '../utils/businessConfigValues.js'
import { configSnapshotCache } from './configSnapshotCache.js'
import {
  findAiSettingsForBusiness,
  upsertAiSettings,
  lockBusinessForConfigChange,
  insertConfigVersion,
  setActiveConfigVersion,
  findConfigVersionForBusiness,
  findActiveConfigVersionForBusiness,
  findConfigVersionsForBusiness,
} from '../repositories/businessConfigRepository.js'
import { findRulesForBusiness } from '../repositories/businessRulesRepository.js'

const BUSINESS_NOT_FOUND_MESSAGE = 'Business not found.'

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
      throw new ApplicationError(404, BUSINESS_NOT_FOUND_MESSAGE)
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

// Replaces every setting and writes a new config version. AI as the default mode needs a verified workspace (#205).
export async function replaceAiSettingsForBusiness({ businessId, staffUserId, settings }) {
  if (settings.defaultMode === 'ai') {
    await requireVerifiedWorkspace(pool, { businessId })
  }
  const { changeResult, versionRow } = await saveConfigChange({
    businessId,
    staffUserId,
    applyChange: (client) => upsertAiSettings(client, { businessId, settings }),
  })
  return {
    settings: toPublicAiSettings(changeResult),
    configVersion: { id: versionRow.id, versionNumber: versionRow.version_number },
  }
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
  const versionRow = await findActiveConfigVersionForBusiness(pool, { businessId })
  if (!versionRow) {
    return null
  }
  const cachedEntry = configSnapshotCache.get(versionRow.id)
  if (cachedEntry !== undefined) {
    return cachedEntry.version
  }
  return cacheVersion(versionRow)
}

function cacheVersion(versionRow) {
  const version = toPublicVersion(versionRow)
  configSnapshotCache.set(versionRow.id, { businessId: versionRow.business_id, version })
  return version
}
