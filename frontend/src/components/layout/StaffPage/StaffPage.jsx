import { useContext } from 'react'
import { Menu } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useCurrentUser } from '../../../hooks/useCurrentUser.jsx'
import { IconButton } from '../../ui/IconButton'
import { StaffMenuContext } from '../AppShell/staffMenuContext.js'
import { EmailVerificationBanner } from '../EmailVerificationBanner'
import { Navbar } from '../Navbar'
import { WorkspaceDeletionBanner } from '../WorkspaceDeletionBanner'
import styles from './StaffPage.module.css'

// One staff page inside AppShell: the top bar with its title, the workspace notices and the page body.
// isBodyFlush removes the body padding for full-height layouts such as the three-pane inbox.
export function StaffPage({ title, subtitle = '', navbarActions = null, isBodyFlush = false, children }) {
  const { currentUser, workspaceDeletionDueAt } = useCurrentUser()
  const { isMenuOpen, openMenu } = useContext(StaffMenuContext)

  return (
    <div className={styles.mainColumn}>
      <Navbar
        title={title}
        subtitle={subtitle}
        leading={
          <IconButton
            label={t('Open menu')}
            variant="outlined"
            className={styles.menuButton}
            onClick={openMenu}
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
  )
}
