import { useEffect, useRef, useState } from 'react'
import { AlertTriangle, ArrowLeft, BadgeCheck, Ban, CheckCircle2, CircleHelp, ChevronDown, Clock, PanelRight, RotateCcw } from 'lucide-react'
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
  open: { label: 'Mark as open', icon: RotateCcw },
  pending: { label: 'Mark as pending', icon: Clock },
  escalated: { label: 'Escalate', icon: AlertTriangle },
  resolved: { label: 'Resolve', icon: CheckCircle2 },
}

function buildStatusActions(currentStatus) {
  return (ALLOWED_STATUS_MOVES[currentStatus] || []).map((targetStatus) => ({
    status: targetStatus,
    ...STATUS_ACTIONS[targetStatus],
    label: currentStatus === 'resolved' ? 'Reopen' : STATUS_ACTIONS[targetStatus].label,
  }))
}

// A visitor can type any name and email (#164), so the thread always says whether the website vouched for them (#217).
function IdentityMark({ isVerified }) {
  const MarkIcon = isVerified ? BadgeCheck : CircleHelp
  return (
    <span
      className={isVerified ? styles.verified : styles.unverified}
      title={isVerified ? 'Signed in on the business\'s website' : 'The visitor typed this name and email. Nobody checked them.'}
    >
      <MarkIcon size={14} aria-hidden="true" />
      {isVerified ? 'Verified' : 'Not verified'}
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
  const [isMenuOpen, setIsMenuOpen] = useState(false)
  const menuReference = useRef(null)
  const statusActions = buildStatusActions(conversation.status)
  const [primaryAction, ...otherActions] = statusActions
  const PrimaryIcon = primaryAction.icon
  const origin = conversation.origin || {}

  useEffect(() => {
    if (!isMenuOpen) {
      return undefined
    }
    const closeOnOutsideClick = (event) => {
      if (!menuReference.current?.contains(event.target)) {
        setIsMenuOpen(false)
      }
    }
    document.addEventListener('mousedown', closeOnOutsideClick)
    return () => document.removeEventListener('mousedown', closeOnOutsideClick)
  }, [isMenuOpen])

  // Escalating asks for an optional reason first, so it opens a dialog instead of changing the status.
  const chooseStatus = (nextStatus) => {
    setIsMenuOpen(false)
    if (nextStatus === 'escalated') {
      onEscalate()
    } else {
      onStatusChange(nextStatus)
    }
  }

  return (
    <header className={styles.threadHeader}>
      <IconButton label="Back to conversations" className={styles.backButton} onClick={onBack}>
        <ArrowLeft size={18} aria-hidden="true" />
      </IconButton>
      <Avatar name={conversation.customerName} size="large" />
      <div className={styles.identity}>
        <h2 className={styles.customerName}>{conversation.customerName || 'Website visitor'}</h2>
        <p className={styles.meta}>
          <CountryFlag flagImageUrl={origin.flagImageUrl} countryCode={origin.countryCode} countryName={origin.countryName} />
          <span>{origin.status === 'detected' ? origin.countryName : 'Location unavailable'}</span>
          <StatusPill status={conversation.status} />
          <ModeBadge mode={conversation.mode} />
          <IdentityMark isVerified={Boolean(conversation.isCustomerVerified)} />
          {conversation.isCustomerBlocked && (
            <span className={styles.blocked} title="This customer cannot write or read the chat until they are unblocked.">
              <Ban size={14} aria-hidden="true" />
              Blocked
            </span>
          )}
        </p>
      </div>

      <div className={styles.actions}>
        {modeControls}
        <div className={styles.splitButton} ref={menuReference}>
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
              aria-label="More status actions"
              aria-haspopup="menu"
              aria-expanded={isMenuOpen}
              onClick={() => setIsMenuOpen((isOpen) => !isOpen)}
              disabled={isUpdatingStatus}
            >
              <ChevronDown size={16} aria-hidden="true" />
            </button>
          )}
          {isMenuOpen && (
            <div className={styles.menu} role="menu">
              {otherActions.map((statusAction) => {
                const ActionIcon = statusAction.icon
                return (
                  <button
                    key={statusAction.status}
                    type="button"
                    role="menuitem"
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
            label={isDetailsOpen ? 'Hide details' : 'Show details'}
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
