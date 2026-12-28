/* eslint-disable jsx-a11y/no-redundant-roles, jsx-a11y/no-interactive-element-to-noninteractive-role -- see roles below */
import styles from './DataTable.module.css'

// columns: [{ key, header, render(row), width?, align?, className?, stopsRowClick? }]. stopsRowClick keeps a click on
// a control inside the cell (a switch, a menu) from also activating the row. A plain, accessible <table> in a card.
// onRowClick opens a row: with the mouse anywhere on it, with the keyboard on its first cell, which is then a button (so
// the first column renders text only, no controls or block elements). caption names the table for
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
              onClick={onRowClick ? () => onRowClick(row) : undefined}
            >
              {columns.map((column, columnIndex) => (
                <td
                  key={column.key}
                  role="cell"
                  data-label={typeof column.header === 'string' ? column.header : undefined}
                  onClick={column.stopsRowClick ? (event) => event.stopPropagation() : undefined}
                  className={`${styles.cell} ${column.align === 'end' ? styles.alignEnd : ''} ${column.className || ''}`}>
                  {onRowClick && columnIndex === 0 ? (
                    // No handler of its own: its click reaches the row.
                    <button type="button" className={styles.rowButton}>
                      {column.render(row)}
                    </button>
                  ) : (
                    column.render(row)
                  )}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
