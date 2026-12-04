import { pool } from '../db/databasePool.js'
import { ApplicationError } from '../utils/applicationError.js'
import { saveConfigChange, toPublicRule } from './businessConfigService.js'
import {
  findRulesForBusiness,
  findRuleForBusiness,
  insertRule,
  updateRule,
  deleteRule,
} from '../repositories/businessRulesRepository.js'

const RULE_NOT_FOUND_MESSAGE = 'Rule not found.'

function toConfigVersionSummary(versionRow) {
  return { id: versionRow.id, versionNumber: versionRow.version_number }
}

export async function listRulesForBusiness({ businessId }) {
  const ruleRows = await findRulesForBusiness(pool, { businessId })
  return ruleRows.map(toPublicRule)
}

export async function getRuleForBusiness({ businessId, ruleId }) {
  const ruleRow = await findRuleForBusiness(pool, { businessId, ruleId })
  if (!ruleRow) {
    throw new ApplicationError(404, RULE_NOT_FOUND_MESSAGE)
  }
  return toPublicRule(ruleRow)
}

// Every write below saves the rule and a new config version in one transaction (#40).
export async function createRuleForBusiness({ businessId, staffUserId, rule }) {
  const { changeResult, versionRow } = await saveConfigChange({
    businessId,
    staffUserId,
    applyChange: (client) => insertRule(client, { businessId, ...rule }),
  })
  return { rule: toPublicRule(changeResult), configVersion: toConfigVersionSummary(versionRow) }
}

export async function updateRuleForBusiness({ businessId, staffUserId, ruleId, changes }) {
  const { changeResult, versionRow } = await saveConfigChange({
    businessId,
    staffUserId,
    applyChange: async (client) => {
      const ruleRow = await updateRule(client, { businessId, ruleId, changes })
      if (!ruleRow) {
        throw new ApplicationError(404, RULE_NOT_FOUND_MESSAGE)
      }
      return ruleRow
    },
  })
  return { rule: toPublicRule(changeResult), configVersion: toConfigVersionSummary(versionRow) }
}

export async function deleteRuleForBusiness({ businessId, staffUserId, ruleId }) {
  const { versionRow } = await saveConfigChange({
    businessId,
    staffUserId,
    applyChange: async (client) => {
      const isDeleted = await deleteRule(client, { businessId, ruleId })
      if (!isDeleted) {
        throw new ApplicationError(404, RULE_NOT_FOUND_MESSAGE)
      }
    },
  })
  return { configVersion: toConfigVersionSummary(versionRow) }
}
