import styles from './DataTable.module.css'

// columns: [{ key, header, render(row), width?, align?, className?, stopsRowClick? }]. stopsRowClick keeps a click on
// a control inside the cell (a switch, a menu) from also activating the row. A plain, accessible <table> in a card.
// onRowClick makes rows keyboard-activatable buttons-in-spirit (Enter and Space). caption names the table for
// screen readers. Below 640px each row becomes a small block with its column names beside the values; the explicit
// roles keep it a table for screen readers, because browsers drop table semantics when the display changes.
export function DataTable({ columns, rows, getRowId, caption, onRowClick = null }) {
  return (
    <div className={styles.wrapper}>
      <table className={styles.table} role="table">
        <caption className="visuallyHidden">{caption}</caption>
        <thead className={styles.head} role="rowgroup">
          <tr role="row">
            {columns.map((column) => (
              <th key={column.key} scope="col" role="columnheader" className={`${styles.headerCell} ${column.align === 'end' ? styles.alignEnd : ''}`} style={{ width: column.width }}>
                {column.header}
              </th>
            ))}
          </tr>
        </thead>
        <tbody role="rowgroup">
          {rows.map((row) => (
            <tr
              key={getRowId(row)}
              role="row"
              className={`${styles.row} ${onRowClick ? styles.clickableRow : ''}`}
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
                  role="cell"
                  data-label={typeof column.header === 'string' ? column.header : undefined}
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
