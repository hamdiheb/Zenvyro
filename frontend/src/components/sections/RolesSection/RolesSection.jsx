import { Check } from 'lucide-react'
import { MarketingSection } from '../MarketingSection'
import styles from './RolesSection.module.css'

// roles: [{ title, icon, points: [string] }]. One column per audience, three bullets each.
export function RolesSection({ id, eyebrow, title, description, roles }) {
  return (
    <MarketingSection id={id} eyebrow={eyebrow} title={title} description={description} tone="plain">
      <div className={styles.grid}>
        {roles.map((role) => {
          const RoleIcon = role.icon
          return (
            <article key={role.title} className={styles.column}>
              <span className={styles.icon}>
                <RoleIcon size={24} aria-hidden="true" />
              </span>
              <h3 className={styles.title}>{role.title}</h3>
              <ul className={styles.points}>
                {role.points.map((point) => (
                  <li key={point} className={styles.point}>
                    <Check size={16} aria-hidden="true" className={styles.check} />
                    <span>{point}</span>
                  </li>
                ))}
              </ul>
            </article>
          )
        })}
      </div>
    </MarketingSection>
  )
}
