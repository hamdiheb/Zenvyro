import styles from './DataTable.module.css'

// columns: [{ key, header, render(row), width?, align?, className?, stopsRowClick? }]. stopsRowClick keeps a click on
// a control inside the cell (a switch, a menu) from also activating the row. A plain, accessible <table> in a card.
// onRowClick makes rows keyboard-activatable buttons-in-spirit (Enter and Space). caption names the table for
// screen readers.
export function DataTable({ columns, rows, getRowId, caption, onRowClick = null }) {
  return (
    <div className={styles.wrapper}>
      <table className={styles.table}>
        <caption className="visuallyHidden">{caption}</caption>
        <thead>
          <tr>
            {columns.map((column) => (
              <th key={column.key} scope="col" className={`${styles.headerCell} ${column.align === 'end' ? styles.alignEnd : ''}`} style={{ width: column.width }}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((row) => (
            <tr
              key={getRowId(row)}
              className={onRowClick ? styles.clickableRow : ''}
              tabIndex={onRowClick ? 0 : undefined}
              onClick={onRowClick ? () => onRowClick(row) : undefined}
              onKeyDown={
                onRowClick
                  ? (event) => {
                      if ((event.key === 'Enter' || event.key === ' ') && event.target === event.currentTarget) {
                        event.preventDefault()
                        onRowClick(row)
                      }
                    }
                  : undefined
              }
            >
              {columns.map((column) => (
                <td
                  key={column.key}
                  onClick={column.stopsRowClick ? (event) => event.stopPropagation() : undefined}
                  className={`${styles.cell} ${column.align === 'end' ? styles.alignEnd : ''} ${column.className || ''}`}>
                  {column.render(row)}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
