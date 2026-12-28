import { Link } from 'react-router-dom'
import styles from './Button.module.css'

// A link that looks like a Button, for navigation calls to action ("Start free now").
// A <button> inside an <a> is invalid HTML, so links get their own element.
// Pass `to` for app routes, or `href` for anchors, mailto and external pages.
/** @param {import('react').ComponentProps<'a'> & { to?: string, variant?: string, size?: string, isFullWidth?: boolean, leadingIcon?: import('react').ReactNode, trailingIcon?: import('react').ReactNode }} props */
export function ButtonLink({
  to,
  href,
  variant = 'primary',
  size = 'medium',
  isFullWidth = false,
  leadingIcon = null,
  trailingIcon = null,
  className = '',
  children,
  ...linkProperties
}) {
  const classNames = [styles.button, styles[variant], styles[size], isFullWidth ? styles.fullWidth : '', className].join(' ')
  const content = (
    <>
      {leadingIcon}
      <span>{children}</span>
      {trailingIcon}
    </>
  )
  if (to) {
    return (
      <Link to={to} className={classNames} {...linkProperties}>
        {content}
      </Link>
    )
  }
  return (
    <a href={href} className={classNames} {...linkProperties}>
      {content}
    </a>
  )
}
