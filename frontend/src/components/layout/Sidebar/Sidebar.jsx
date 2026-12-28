import { useLocation } from 'react-router-dom'
import {
  AlertTriangle,
  BookOpen,
  BarChart3,
  ClipboardList,
  Code2,
  Contact,
  HandCoins,
  History,
  Inbox,
  LayoutGrid,
  MessageSquare,
  MessageSquareText,
  PanelLeft,
  ShieldCheck,
  Sparkles,
  Tag,
  UserCheck,
  Users,
  Webhook,
  Workflow,
  X,
} from 'lucide-react'
import { useEscalatedCount } from '../../../hooks/useEscalatedCount.js'
import { useStaffNotifications } from '../../../hooks/useStaffNotifications.jsx'
import { BrandLogo } from '../../ui/BrandLogo'
import { IconButton } from '../../ui/IconButton'
import { SidebarNavItem } from '../SidebarNavItem'
import { UserMenu } from '../UserMenu'
import styles from './Sidebar.module.css'

// Left navigation (DESIGN_GUIDELINES.md §6.1). Items without a page yet stay disabled with a "Soon" tag;
// the tag goes when the page ships. Inside the small-screen menu it gets onClose instead of onToggleCollapsed.
// Email and WhatsApp are post-MVP channels, so only Website Chat is listed.
/** @param {{ businessName: string, currentUser: any, isCollapsed?: boolean, onToggleCollapsed?: () => void, onClose?: (() => void) | null, onSignOut: () => void }} props */
export function Sidebar({ businessName, currentUser, isCollapsed = false, onToggleCollapsed, onClose = null, onSignOut }) {
  const { pathname, search } = useLocation()
  const { escalatedCount } = useEscalatedCount()
  const { unreadCounts, onlineUserIds } = useStaffNotifications()
  const unreadConversationCount = Object.keys(unreadCounts).length
  const isInboxRoute = pathname.startsWith('/agent')
  const inboxFilters = new URLSearchParams(search)
  const isAssignedToMeView = isInboxRoute && inboxFilters.get('view') === 'mine'
  const isEscalatedView = isInboxRoute && inboxFilters.get('status') === 'escalated'
  const sectionTitle = (title) => <p className={styles.sectionTitle}>{isCollapsed ? '' : title}</p>

  return (
    <aside className={`${styles.sidebar} ${isCollapsed ? styles.collapsed : ''} ${onClose ? styles.inMenu : ''}`}>
      <div className={styles.brandRow}>
        <BrandLogo isWordmarkVisible={!isCollapsed} />
        {onClose ? (
          <IconButton label="Close menu" onClick={onClose}>
            <X size={20} aria-hidden="true" />
          </IconButton>
        ) : (
          <IconButton label={isCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} size="small" onClick={onToggleCollapsed}>
            <PanelLeft size={18} aria-hidden="true" />
          </IconButton>
        )}
      </div>

      {!isCollapsed && (
        <div className={styles.businessName} title="Business">
          {businessName || 'Your workspace'}
        </div>
      )}

      <nav className={styles.navigation} aria-label="Main navigation">
        {sectionTitle('Main')}
        <SidebarNavItem to="/dashboard" icon={LayoutGrid} label="Overview" isCollapsed={isCollapsed} />
        <SidebarNavItem
          to="/agent"
          icon={Inbox}
          label="Inbox"
          isCollapsed={isCollapsed}
          isActive={isInboxRoute && !isAssignedToMeView && !isEscalatedView}
          badgeCount={unreadConversationCount}
          badgeDescription={unreadConversationCount === 1 ? 'unread conversation' : 'unread conversations'}
          badgeTone="info"
        />
        <SidebarNavItem
          to="/agent?view=mine"
          icon={UserCheck}
          label="Assigned to me"
          isCollapsed={isCollapsed}
          isActive={isAssignedToMeView}
        />
        <SidebarNavItem
          to="/agent?status=escalated"
          icon={AlertTriangle}
          label="Escalated"
          isCollapsed={isCollapsed}
          isActive={isEscalatedView}
          badgeCount={escalatedCount}
          badgeDescription="escalated conversations"
        />
        <SidebarNavItem
          to="/dashboard/customers"
          icon={Contact}
          label="Customers"
          isCollapsed={isCollapsed}
          isActive={pathname.startsWith('/dashboard/customers')}
        />
        <SidebarNavItem to="/dashboard/requests" icon={HandCoins} label="Requests" isCollapsed={isCollapsed} />

        {sectionTitle('AI and knowledge')}
        <SidebarNavItem to="/dashboard/rules" icon={Workflow} label="Business rules" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/knowledge" icon={BookOpen} label="Knowledge base" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/settings/ai" icon={Sparkles} label="AI settings" isCollapsed={isCollapsed} />

        {sectionTitle('Workspace')}
        <SidebarNavItem to="/dashboard/canned-responses" icon={MessageSquareText} label="Canned responses" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/labels" icon={Tag} label="Labels" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/team" icon={Users} label="Team" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/install" icon={Code2} label="Install widget" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/integrations" icon={Webhook} label="API and webhooks" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/settings/versions" icon={History} label="Configuration history" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/analytics" icon={BarChart3} label="Analytics" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/audit-log" icon={ClipboardList} label="Activity log" isCollapsed={isCollapsed} />
        <SidebarNavItem to="/dashboard/data-privacy" icon={ShieldCheck} label="Data and privacy" isCollapsed={isCollapsed} />

        {sectionTitle('Channels')}
        <SidebarNavItem to="/agent" icon={MessageSquare} label="Website Chat" isCollapsed={isCollapsed} isActive={false} />
      </nav>

      <div className={styles.footer}>
        {currentUser && (
          <UserMenu
            userName={currentUser.name}
            userRole={currentUser.role}
            isOnline={onlineUserIds.has(currentUser.id)}
            onSignOut={onSignOut}
            isCollapsed={isCollapsed}
          />
        )}
      </div>
    </aside>
  )
}
