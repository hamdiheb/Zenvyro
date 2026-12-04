import { useEffect, useState } from 'react'
import { getAiSettings } from '../api/businessSettingsApi.js'
import { listBusinessRules } from '../api/businessRulesApi.js'
import { listConversations } from '../api/conversationsApi.js'
import { listKnowledgeArticles } from '../api/knowledgeArticlesApi.js'
import { listStaffUsers } from '../api/usersApi.js'

// Which setup steps are done, each worked out from an existing endpoint (DESIGN_GUIDELINES.md §6.2 A).
// A step is null while unknown (still loading or its request failed), so the page never shows a wrong tick.
// There is no widget status endpoint: the first conversation received proves the widget is installed.
export function useOnboardingProgress() {
  const [progress, setProgress] = useState({ isLoading: true, steps: {} })

  useEffect(() => {
    let isCancelled = false
    const settle = (request, readValue) => request.then(readValue, () => null)
    Promise.all([
      settle(getAiSettings(), (response) => Boolean(response.settings.updatedAt)),
      settle(listBusinessRules(), (response) => response.rules.length > 0),
      settle(listKnowledgeArticles({ limit: 1 }), (response) => response.articles.length > 0),
      settle(listConversations({ view: 'all', limit: 1 }), (response) => response.conversations.length > 0),
      settle(listStaffUsers(), (response) => response.users.length > 1),
    ]).then(([brandVoice, rule, article, widget, teammate]) => {
      if (!isCancelled) {
        setProgress({ isLoading: false, steps: { brandVoice, rule, article, widget, teammate } })
      }
    })
    return () => {
      isCancelled = true
    }
  }, [])

  return progress
}
