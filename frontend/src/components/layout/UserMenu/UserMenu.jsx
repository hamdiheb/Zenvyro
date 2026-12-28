import { useNavigate } from 'react-router-dom'
import { ChevronUp, LogOut, UserCog } from 'lucide-react'
import { useMenu } from '../../../hooks/useMenu.js'
import { Avatar } from '../../ui/Avatar'
import styles from './UserMenu.module.css'

const ROLE_LABELS = { owner: 'Owner', admin: 'Admin', agent: 'Agent' }

// The user card at the bottom of the sidebar. Clicking it opens a small menu: account settings (#206) and sign out.
// isOnline: the live connection works, so colleagues see this person as online (#232).
export function UserMenu({ userName, userRole, isOnline = false, onSignOut, isCollapsed = false }) {
  const { isOpen: isMenuOpen, close, containerReference, buttonProps, menuProps } = useMenu()
  const navigate = useNavigate()

  return (
    <div className={styles.userMenu} ref={containerReference}>
      <button
        type="button"
        className={`${styles.userCard} ${isCollapsed ? styles.collapsed : ''}`}
        {...buttonProps}
        title={isCollapsed ? userName : undefined}
      >
        <Avatar name={userName} size="medium" isOnline={isOnline} />
        {!isCollapsed && (
          <>
            <span className={styles.identity}>
              <span className={styles.userName}>{userName}</span>
              <span className={styles.userRole}>{ROLE_LABELS[userRole] || userRole}</span>
            </span>
            <ChevronUp size={16} aria-hidden="true" className={`${styles.chevron} ${isMenuOpen ? '' : styles.chevronClosed}`} />
          </>
        )}
      </button>
      {isMenuOpen && (
        <div className={styles.menu} aria-label="Your account" {...menuProps}>
          <button
            type="button"
            role="menuitem"
            tabIndex={-1}
            className={`${styles.menuItem} ${styles.menuItemNeutral}`}
            onClick={() => {
              close()
              navigate('/account')
            }}
          >
            <UserCog size={16} aria-hidden="true" />
            Account settings
          </button>
          <button type="button" role="menuitem" tabIndex={-1} className={styles.menuItem} onClick={onSignOut}>
            <LogOut size={16} aria-hidden="true" />
            Sign out
          </button>
        </div>
      )}
    </div>
  )
}
