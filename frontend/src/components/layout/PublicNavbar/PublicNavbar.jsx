import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { LayoutGrid, Menu } from 'lucide-react'
import { t } from '../../../i18n/staffTexts.js'
import { useCurrentUser } from '../../../hooks/useCurrentUser.jsx'
import { BrandLogo } from '../../ui/BrandLogo'
import { ButtonLink } from '../../ui/Button'
import { IconButton } from '../../ui/IconButton'
import { MobileMenuSheet } from '../MobileMenuSheet'
import styles from './PublicNavbar.module.css'

const SCROLLED_OFFSET_PIXELS = 8

// The public website's top bar. Transparent over the hero, white with a border once the page scrolls.
// A signed-in visitor sees "Open dashboard" instead of Sign in and Start free.
export function PublicNavbar({ links }) {
  const { currentUser, isSessionLoading } = useCurrentUser()
  const [isScrolled, setIsScrolled] = useState(false)
  const [isMenuOpen, setIsMenuOpen] = useState(false)

  useEffect(() => {
    const updateScrolledState = () => setIsScrolled(window.scrollY > SCROLLED_OFFSET_PIXELS)
    updateScrolledState()
    window.addEventListener('scroll', updateScrolledState, { passive: true })
    return () => window.removeEventListener('scroll', updateScrolledState)
  }, [])

  const isSignedIn = Boolean(currentUser)
  // While /me is loading, show nothing on the right rather than flashing the wrong buttons.
  const accountActions = isSessionLoading ? null : isSignedIn ? (
    <ButtonLink to="/dashboard" size="small" leadingIcon={<LayoutGrid size={16} aria-hidden="true" />}>
      {t('Open dashboard')}
    </ButtonLink>
  ) : (
    <>
      <ButtonLink to="/sign-in" variant="ghost" size="small" className={styles.signInLink}>
        {t('Sign in')}
      </ButtonLink>
      <ButtonLink to="/sign-up" size="small">
        {t('Start free')}
      </ButtonLink>
    </>
  )

  return (
    <header className={`${styles.navbar} ${isScrolled ? styles.scrolled : ''}`}>
      <div className={styles.inner}>
        <Link to="/" className={styles.brandLink} aria-label={t('Zenvyro home')}>
          <BrandLogo />
        </Link>
        <nav className={styles.links} aria-label={t('Website sections')}>
          {links.map((link) => (
            <a key={link.href} href={link.href} className={styles.link}>
              {link.label}
            </a>
          ))}
        </nav>
        <div className={styles.actions}>{accountActions}</div>
        <div className={styles.mobileActions}>
          {!isSessionLoading && !isSignedIn && (
            <ButtonLink to="/sign-up" size="small">
              {t('Start free')}
            </ButtonLink>
          )}
          <IconButton label={t('Open menu')} onClick={() => setIsMenuOpen(true)} aria-haspopup="dialog" aria-expanded={isMenuOpen}>
            <Menu size={20} aria-hidden="true" />
          </IconButton>
        </div>
      </div>
      <MobileMenuSheet
        isOpen={isMenuOpen}
        onClose={() => setIsMenuOpen(false)}
        links={links}
        footer={
          isSignedIn ? (
            <ButtonLink to="/dashboard" size="large" isFullWidth>
              {t('Open dashboard')}
            </ButtonLink>
          ) : (
            <>
              <ButtonLink to="/sign-up" size="large" isFullWidth>
                {t('Start free')}
              </ButtonLink>
              <ButtonLink to="/sign-in" variant="secondary" size="large" isFullWidth>
                {t('Sign in')}
              </ButtonLink>
            </>
          )
        }
      />
    </header>
  )
}
