import { useCallback, useMemo, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { t } from '../../../i18n/staffTexts.js'
import { useCurrentUser } from '../../../hooks/useCurrentUser.jsx'
import { useToast } from '../../../hooks/useToast.jsx'
import { NavigationDrawer } from '../NavigationDrawer'
import { Sidebar } from '../Sidebar'
import { StaffMenuContext } from './staffMenuContext.js'
import styles from './AppShell.module.css'

const SIDEBAR_COLLAPSED_STORAGE_KEY = 'zenvyro.isSidebarCollapsed'

const SIGN_OUT_FAILED_MESSAGE = t('You are still signed in: signing out did not work. Please try again.')

function readStoredCollapsedState() {
  try {
    return localStorage.getItem(SIDEBAR_COLLAPSED_STORAGE_KEY) === 'true'
  } catch {
    return false
  }
}

// The frame around every staff page: the sidebar, and next to it the page (StaffPage). It stays mounted while the
// person moves between pages (#195). Below 1024px the sidebar is hidden, and the menu button of StaffPage opens it
// as a drawer.
export function AppShell({ children }) {
  const { currentUser, businessName, signOut } = useCurrentUser()
  const navigate = useNavigate()
  const { key: locationKey } = useLocation()
  const { showToast } = useToast()
  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(readStoredCollapsedState)
  // Where the menu was opened. Any navigation, the back button too, leaves that place and so closes it.
  const [menuLocationKey, setMenuLocationKey] = useState(null)
  const isMenuOpen = menuLocationKey === locationKey
  const openMenu = useCallback(() => setMenuLocationKey(locationKey), [locationKey])
  const closeMenu = useCallback(() => setMenuLocationKey(null), [])
  const staffMenu = useMemo(() => ({ isMenuOpen, openMenu }), [isMenuOpen, openMenu])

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
      <NavigationDrawer isOpen={isMenuOpen} onClose={closeMenu}>
        <Sidebar businessName={businessName} currentUser={currentUser} onClose={closeMenu} onSignOut={handleSignOut} />
      </NavigationDrawer>
      <StaffMenuContext.Provider value={staffMenu}>{children}</StaffMenuContext.Provider>
    </div>
  )
}
