import { Link } from 'react-router-dom'
import styles from './Footer.module.css'

// A site footer: a brand block, link columns and a bottom bar.
// linkColumns: [{ title, links: [{ label, href } | { label, to }] }]. `to` is an app route (react-router),
// `href` an anchor, mailto or external page. brandBlock replaces the plain brand name and tagline.
export function Footer({ brandName = '', tagline = '', brandBlock = null, linkColumns = [], bottomNote = '', bottomTrailing = null }) {
  return (
    <footer className={styles.footer}>
      <div className={styles.inner}>
        <div className={styles.brandBlock}>
          {brandBlock || (
            <>
              <p className={styles.brandName}>{brandName}</p>
              {tagline && <p className={styles.tagline}>{tagline}</p>}
            </>
          )}
        </div>
        {linkColumns.map((linkColumn) => (
          <nav key={linkColumn.title} className={styles.column} aria-label={linkColumn.title}>
            <p className={styles.columnTitle}>{linkColumn.title}</p>
            <ul>
              {linkColumn.links.map((footerLink) => (
                <li key={footerLink.label}>
                  {footerLink.to ? (
                    <Link to={footerLink.to} className={styles.link}>
                      {footerLink.label}
                    </Link>
                  ) : (
                    <a href={footerLink.href} className={styles.link}>
                      {footerLink.label}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
      {(bottomNote || bottomTrailing) && (
        <div className={styles.bottomBar}>
          <p>{bottomNote}</p>
          {bottomTrailing}
        </div>
      )}
    </footer>
  )
}
