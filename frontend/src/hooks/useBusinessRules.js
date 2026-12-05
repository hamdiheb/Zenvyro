import { useCallback, useEffect, useState } from 'react'
import {
  createBusinessRule,
  deleteBusinessRule,
  listBusinessRules,
  updateBusinessRule,
} from '../api/businessRulesApi.js'

// The business's rules, with create / update / remove that keep the list in step with the server.
// Each mutation resolves with the API response (which carries the new configVersion) and rejects with
// an ApiRequestError, so the page decides how to tell the user.
export function useBusinessRules() {
  const [rulesState, setRulesState] = useState({ rules: [], isLoading: true, errorMessage: '' })

  const loadRules = useCallback(async () => {
    try {
      const rulesResponse = await listBusinessRules()
      setRulesState({ rules: rulesResponse.rules, isLoading: false, errorMessage: '' })
    } catch (error) {
      setRulesState({ rules: [], isLoading: false, errorMessage: error.message })
    }
  }, [])

  useEffect(() => {
    const firstLoadId = setTimeout(loadRules, 0)
    return () => clearTimeout(firstLoadId)
  }, [loadRules])

  const createRule = useCallback(async (ruleFields) => {
    const createResponse = await createBusinessRule(ruleFields)
    setRulesState((currentState) => ({ ...currentState, rules: [...currentState.rules, createResponse.rule] }))
    return createResponse
  }, [])

  const updateRule = useCallback(async (ruleId, changes) => {
    const updateResponse = await updateBusinessRule(ruleId, changes)
    setRulesState((currentState) => ({
      ...currentState,
      rules: currentState.rules.map((rule) => (rule.id === ruleId ? updateResponse.rule : rule)),
    }))
    return updateResponse
  }, [])

  const removeRule = useCallback(async (ruleId) => {
    const removeResponse = await deleteBusinessRule(ruleId)
    setRulesState((currentState) => ({ ...currentState, rules: currentState.rules.filter((rule) => rule.id !== ruleId) }))
    return removeResponse
  }, [])

  return { ...rulesState, reloadRules: loadRules, createRule, updateRule, removeRule }
}
