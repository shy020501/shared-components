import type { DataTableColumn } from '@shared-components/data-table'
import type { CSSProperties } from 'react'

type Book = { id: string; title: string; genre: string; stock: number; price: number }
export type InventoryProps = {
  books: Book[]
  options: {
    caption: string
    columns: 'short' | 'standard' | 'full'
    pageSize: number
    filters: boolean
    sortable: boolean
    covers: boolean
    state: 'ready' | 'loading' | 'error' | 'empty'
  }
  style: CSSProperties & Record<string, string | undefined>
  recover: () => void
}

export function tableOptions({ books, options }: InventoryProps) {
  const { state, columns: preset, pageSize, filters, sortable } = options
  const filter = filters ? true : undefined
  const columns: DataTableColumn<Book>[] = [
    { id: 'id', title: '번호', accessor: row => row.id },
    { id: 'title', title: '도서명', accessor: row => row.title, filter, sortable },
  ]
  if (preset !== 'short') {
    columns.push({ id: 'genre', title: '분류', accessor: row => row.genre, filter })
  }
  columns.push({ id: 'stock', title: '재고', accessor: row => row.stock, sortable })
  if (preset === 'full') {
    columns.push({ id: 'price', title: '정가', accessor: row => row.price, sortable })
  }
  return {
    rows: state === 'empty' ? [] : books,
    columns, getRowId: (book: Book) => book.id, pageSize,
    loading: state === 'loading',
    error: state === 'error' ? '재고를 불러오지 못했습니다.' : undefined,
  }
}

export function BookTitle({ row, covers }: { row: Book; covers: boolean }) {
  return <span className="book-title">
    {covers && <span className="book-cover" aria-hidden="true" data-genre={row.genre} />}
    <strong>{row.title}</strong>
  </span>
}

export function Stock({ stock }: { stock: number }) {
  return <span className="book-stock" data-low={stock <= 2}>
    {stock}권{stock <= 2 && <small>{stock === 0 ? '품절' : '소량'}</small>}
  </span>
}

export function Recovery({ options, recover }: InventoryProps) {
  if (options.state === 'ready') return null
  return <button type="button" className="book-action" onClick={event => {
    event.currentTarget.closest('section')?.focus()
    recover()
  }}>
    {options.state === 'error' ? '다시 시도' : options.state === 'loading' ? '취소' : '목록 복원'}
  </button>
}
