import { useNavigate } from 'react-router-dom'
import { t } from '../i18n/staffTexts.js'
import { useCurrentUser } from '../hooks/useCurrentUser.jsx'
import { useConversationCounts } from '../hooks/useConversationCounts.js'
import { useDocumentTitle } from '../hooks/useDocumentTitle.js'
import { useOnboardingProgress } from '../hooks/useOnboardingProgress.js'
import { useToast } from '../hooks/useToast.jsx'
import { readGreeting } from '../utils/dateFormatting.js'
import { isStaffManager } from '../utils/staffRoles.js'
import { StaffPage } from '../components/layout/StaffPage'
import { ConversationCountCards } from '../components/overview/ConversationCountCards'
import { EscalatedConversations } from '../components/overview/EscalatedConversations'
import { OnboardingChecklist } from '../components/overview/OnboardingChecklist'
import styles from './OverviewPage.module.css'

const CHECKLIST_STEPS = [
  { key: 'brandVoice', title: t('Set your brand voice'), description: t('Tell the AI how your business sounds.'), to: '/dashboard/settings/ai' },
  { key: 'rule', title: t('Add your first business rule'), description: t('A rule the AI and your replies must follow.'), to: '/dashboard/rules' },
  { key: 'article', title: t('Add a knowledge article'), description: t('What the AI may use to answer customers.'), to: '/dashboard/knowledge' },
  { key: 'widget', title: t('Install the chat widget'), description: t('Add the chat to your website. Done when a page with the chat is opened.'), to: '/dashboard/install' },
  { key: 'teammate', title: t('Invite a teammate'), description: t('Share the inbox with your team.'), to: '/dashboard/team' },
]

// Overview: who is waiting for a person, then the conversation counts, then the setup checklist. The KPI change lines, volume chart, AI activity and
// rule hits wait for the analytics endpoint (DESIGN_GUIDELINES.md §11), so they are not shown with made-up numbers.
export function OverviewPage() {
  useDocumentTitle(t('Overview'))
  const { currentUser } = useCurrentUser()
  const firstName = currentUser?.name?.split(' ')[0] || ''
  const canDismiss = isStaffManager(currentUser)
  const { showToast } = useToast()
  const { onboarding, dismiss } = useOnboardingProgress()
  const { counts, rating, escalatedConversations, isLoading: isLoadingCounts } = useConversationCounts()
  const navigate = useNavigate()

  const steps = CHECKLIST_STEPS.map((step) => ({ ...step, isDone: onboarding?.steps[step.key] ?? null }))
  const isEverythingDone = steps.every((step) => step.isDone === true)
  const showChecklist = onboarding !== null && !isEverythingDone && !onboarding.isDismissed

  const dismissChecklist = async () => {
    try {
      await dismiss()
      showToast({ tone: 'success', message: t('Checklist hidden for your whole team.') })
    } catch (error) {
      showToast({ tone: 'error', message: error.message })
    }
  }

  const countCards = [
    { key: 'open', label: t('Open conversations'), to: '/agent?status=open', count: counts?.open ?? null },
    { key: 'pending', label: t('Pending'), to: '/agent?status=pending', count: counts?.pending ?? null },
    { key: 'escalated', label: t('Escalated now'), to: '/agent?status=escalated', count: counts?.escalated ?? null },
  ]

  return (
    <StaffPage title={`${readGreeting()}, ${firstName}`} subtitle={t("Here's what's happening with your support team today.")}>
      <div className={styles.page}>
        <EscalatedConversations
          conversations={escalatedConversations}
          totalCount={counts?.escalated ?? null}
          isLoading={isLoadingCounts}
          onSelect={(conversationId) => navigate(`/agent/conversations/${conversationId}`)}
        />
        <ConversationCountCards cards={countCards} rating={rating} />
        {showChecklist && <OnboardingChecklist steps={steps} onDismiss={canDismiss ? dismissChecklist : null} />}
      </div>
    </StaffPage>
  )
}
