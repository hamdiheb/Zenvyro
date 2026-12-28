import { AlertTriangle, ArrowLeft, BadgeCheck, Ban, CheckCircle2, CircleHelp, ChevronDown, Clock, PanelRight, RotateCcw } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useMenu } from '../../../hooks/useMenu.js'
import { Avatar } from '../../ui/Avatar'
import { Button } from '../../ui/Button'
import { CountryFlag } from '../../ui/CountryFlag'
import { IconButton } from '../../ui/IconButton'
import { ModeBadge } from '../../ui/ModeBadge'
import { StatusPill } from '../../ui/StatusPill'
import styles from './ThreadHeader.module.css'

// The moves the server's state machine allows (conversationStateMachine.js). Anything else would answer 409.
const ALLOWED_STATUS_MOVES = {
  open: ['resolved', 'pending', 'escalated'],
  pending: ['resolved', 'open', 'escalated'],
  escalated: ['resolved', 'open', 'pending'],
  resolved: ['open'],
}

const STATUS_ACTIONS = {
  open: { label: t('Mark as open'), icon: RotateCcw },
  pending: { label: t('Mark as pending'), icon: Clock },
  escalated: { label: t('Escalate'), icon: AlertTriangle },
  resolved: { label: t('Resolve'), icon: CheckCircle2 },
}

function buildStatusActions(currentStatus) {
  return (ALLOWED_STATUS_MOVES[currentStatus] || []).map((targetStatus) => ({
    status: targetStatus,
    ...STATUS_ACTIONS[targetStatus],
    label: currentStatus === 'resolved' ? t('Reopen') : STATUS_ACTIONS[targetStatus].label,
  }))
}

// A visitor can type any name and email (#164), so the thread always says whether the website vouched for them (#217).
function IdentityMark({ isVerified }) {
  const MarkIcon = isVerified ? BadgeCheck : CircleHelp
  return (
    <span
      className={isVerified ? styles.verified : styles.unverified}
      title={isVerified ? t("Signed in on the business's website") : t('The visitor typed this name and email. Nobody checked them.')}
    >
      <MarkIcon size={14} aria-hidden="true" />
      {isVerified ? t('Verified') : t('Not verified')}
    </span>
  )
}

// modeControls is the Take over / Hand back to AI button (ModeControls), passed in by the page.
export function ThreadHeader({
  conversation,
  onStatusChange,
  onEscalate,
  isUpdatingStatus,
  onBack,
  onToggleDetails,
  isDetailsOpen,
  modeControls = null,
}) {
  const { isOpen: isMenuOpen, close, containerReference, buttonProps, menuProps } = useMenu()
  const statusActions = buildStatusActions(conversation.status)
  const [primaryAction, ...otherActions] = statusActions
  const PrimaryIcon = primaryAction.icon
  const origin = conversation.origin || {}

  // Escalating asks for an optional reason first, so it opens a dialog instead of changing the status.
  const chooseStatus = (nextStatus) => {
    close()
    if (nextStatus === 'escalated') {
      onEscalate()
    } else {
      onStatusChange(nextStatus)
    }
  }

  return (
    <header className={styles.threadHeader}>
      <IconButton label={t('Back to conversations')} className={styles.backButton} onClick={onBack}>
        <ArrowLeft size={18} aria-hidden="true" />
      </IconButton>
      <Avatar name={conversation.customerName} size="large" />
      <div className={styles.identity}>
        <h2 className={styles.customerName}>{conversation.customerName || t('Website visitor')}</h2>
        <p className={styles.meta}>
          <CountryFlag flagImageUrl={origin.flagImageUrl} countryCode={origin.countryCode} countryName={origin.countryName} />
          <span>{origin.status === 'detected' ? origin.countryName : t('Location unavailable')}</span>
          <StatusPill status={conversation.status} />
          <ModeBadge mode={conversation.mode} />
          <IdentityMark isVerified={Boolean(conversation.isCustomerVerified)} />
          {conversation.isCustomerBlocked && (
            <span className={styles.blocked} title={t('This customer cannot write or read the chat until they are unblocked.')}>
              <Ban size={14} aria-hidden="true" />
              {t('Blocked')}
            </span>
          )}
        </p>
      </div>

      <div className={styles.actions}>
        {modeControls}
        <div className={styles.splitButton} ref={containerReference}>
          <Button
            variant={primaryAction.status === 'resolved' ? 'primary' : 'secondary'}
            size="small"
            leadingIcon={<PrimaryIcon size={16} aria-hidden="true" />}
            onClick={() => chooseStatus(primaryAction.status)}
            isLoading={isUpdatingStatus}
            className={otherActions.length > 0 ? styles.splitMain : ''}
          >
            {primaryAction.label}
          </Button>
          {otherActions.length > 0 && (
            <button
              type="button"
              className={styles.splitToggle}
              aria-label={t('More status actions')}
              {...buttonProps}
              disabled={isUpdatingStatus}
            >
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          )}
          {isMenuOpen && (
            <div className={styles.menu} aria-label={t('More status actions')} {...menuProps}>
              {otherActions.map((statusAction) => {
                const ActionIcon = statusAction.icon
                return (
                  <button
                    key={statusAction.status}
                    type="button"
                    role="menuitem"
                    tabIndex={-1}
                    className={styles.menuItem}
                    onClick={() => chooseStatus(statusAction.status)}
                  >
                    <ActionIcon size={16} aria-hidden="true" />
                    {statusAction.label}
                  </button>
                )
              })}
            </div>
          )}
        </div>
        {onToggleDetails && (
          <IconButton
            label={isDetailsOpen ? t('Hide details') : t('Show details')}
            variant={isDetailsOpen ? 'ghost' : 'outlined'}
            onClick={onToggleDetails}
          >
            <PanelRight size={18} aria-hidden="true" />
          </IconButton>
        )}
      </div>
    </header>
  )
}
