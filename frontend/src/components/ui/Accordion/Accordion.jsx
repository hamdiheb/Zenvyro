import { useId, useState } from 'react'
import { ChevronDown } from 'lucide-react'
import styles from './Accordion.module.css'

// items: [{ id, title, content }]. One item open at a time; each header is a real button with
// aria-expanded, so the list works with the keyboard and screen readers.
export function Accordion({ items, initiallyOpenId = null, className = '' }) {
  const [openItemId, setOpenItemId] = useState(initiallyOpenId)
  const baseId = useId()

  return (
    <div className={`${styles.accordion} ${className}`}>
      {items.map((item) => {
        const isOpen = item.id === openItemId
        const headerId = `${baseId}-${item.id}-header`
        const panelId = `${baseId}-${item.id}-panel`
        return (
          <div key={item.id} className={`${styles.item} ${isOpen ? styles.open : ''}`}>
            <h3 className={styles.heading}>
              <button
                id={headerId}
                type="button"
                className={styles.trigger}
                aria-expanded={isOpen}
                aria-controls={panelId}
                onClick={() => setOpenItemId(isOpen ? null : item.id)}
              >
                <span>{item.title}</span>
                <ChevronDown size={18} aria-hidden="true" className={styles.chevron} />
              </button>
            </h3>
            <div id={panelId} role="region" aria-labelledby={headerId} className={styles.panel} hidden={!isOpen}>
              {item.content}
            </div>
          </div>
        )
      })}
    </div>
  )
}
