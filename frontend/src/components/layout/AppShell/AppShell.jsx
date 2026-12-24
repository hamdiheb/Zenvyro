import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Menu } from 'lucide-react'
import { useCurrentUser } from '../../../hooks/useCurrentUser.jsx'
import { useToast } from '../../../hooks/useToast.jsx'
import { IconButton } from '../../ui/IconButton'
import { Navbar } from '../Navbar'
import { NavigationDrawer } from '../NavigationDrawer'
import { Sidebar } from '../Sidebar'
import { WorkspaceDeletionBanner } from '../WorkspaceDeletionBanner'
import { EmailVerificationBanner } from '../EmailVerificationBanner'
import styles from './AppShell.module.css'

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'zenvyro.isSidebarCollapsed'

const SIGN_OUT_FAILED_MESSAGE = 'You are still signed in: signing out did not work. Please try again.'

function readStoredCollapsedState() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

// The staff page frame: sidebar on the left, top bar and page body on the right. Below 1024px the sidebar is
// hidden and a button in the top bar opens it as a drawer.
// isBodyFlush removes the body padding for full-height layouts such as the three-pane inbox.
export function AppShell({ title, subtitle = '', navbarActions = null, isBodyFlush = false, children }) {
  const { currentUser, businessName, workspaceDeletionDueAt, signOut } = useCurrentUser()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(readStoredCollapsedState)
  const [isMenuOpen, setIsMenuOpen] = useState(false)

  const toggleSidebar = () => {
    setIsSidebarCollapsed((isCollapsed) => {
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_STORAGE_KEY, String(!isCollapsed))
      } catch {
        // The preference is optional; ignore blocked storage.
      }
      return !isCollapsed
    })
  }

  const handleSignOut = async () => {
    try {
      await signOut()
    } catch {
      showToast({ tone: 'error', message: SIGN_OUT_FAILED_MESSAGE })
      return
    }
    navigate('/sign-in', { replace: true })
  }

  return (
    <div className={styles.appShell}>
      <div className={styles.sidebarColumn}>
        <Sidebar
          businessName={businessName}
          currentUser={currentUser}
          isCollapsed={isSidebarCollapsed}
          onToggleCollapsed={toggleSidebar}
          onSignOut={handleSignOut}
        />
      </div>
      <NavigationDrawer isOpen={isMenuOpen} onClose={() => setIsMenuOpen(false)}>
        <Sidebar businessName={businessName} currentUser={currentUser} onClose={() => setIsMenuOpen(false)} onSignOut={handleSignOut} />
      </NavigationDrawer>
      <div className={styles.mainColumn}>
        <Navbar
          title={title}
          subtitle={subtitle}
          leading={
            <IconButton
              label="Open menu"
              variant="outlined"
              className={styles.menuButton}
              onClick={() => setIsMenuOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={isMenuOpen}
            >
              <Menu size={20} aria-hidden="true" />
            </IconButton>
          }
          trailing={navbarActions}
        />
        {/* null means not confirmed; undefined means an older API that does not report it (#205). */}
        {currentUser && currentUser.emailVerifiedAt === null && (
          <EmailVerificationBanner email={currentUser.email} isOwner={currentUser.role === 'owner'} />
        )}
        {workspaceDeletionDueAt && (
          <WorkspaceDeletionBanner deletionDueAt={workspaceDeletionDueAt} isOwner={currentUser?.role === 'owner'} />
        )}
        <main className={`${styles.body} ${isBodyFlush ? styles.flush : ''}`}>{children}</main>
      </div>
    </div>
  )
}
