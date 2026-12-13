import { DataTable } from '@shared-components/data-table'
import { BookTitle, Recovery, Stock, tableOptions, type InventoryProps } from './Books'

export function Inventory(props: InventoryProps & { custom: boolean }) {
  const { options, custom, style } = props
  const data = tableOptions(props)
  const columns = data.columns.map((column): typeof column => {
    if (!custom) return column
    switch (column.id) {
      case 'title': return { ...column, cell: row => <BookTitle row={row} covers={options.covers} /> }
      case 'stock': return { ...column, cell: row => <Stock stock={row.stock} /> }
      case 'price': return { ...column, cell: row => row.price.toLocaleString('ko-KR') + '원' }
      default: return column
    }
  })
  return (
    <section className="book-desk" aria-label={options.caption} tabIndex={-1} style={style}>
      <DataTable {...data} columns={columns} caption={options.caption}
        className={custom ? 'book-orders' : undefined}
        empty={custom ? '조건에 맞는 도서가 없습니다.' : undefined} />
      <Recovery {...props} />
    </section>
  )
}
