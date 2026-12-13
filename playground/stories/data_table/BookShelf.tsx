import { useRef } from 'react'
import { useDataTable } from '@shared-components/data-table'
import { BookTitle, Recovery, Stock, tableOptions, type InventoryProps } from './Books'

type View = 'cards' | 'list'
export function BookShelf(props: InventoryProps & {
  options: { view: View }
  switchView: (view: View) => void
}) {
  const { options, style, switchView } = props
  const { caption, columns, covers, view } = options
  const data = tableOptions(props)
  const t = useDataTable(data)
  const summary = useRef<HTMLParagraphElement>(null)
  function goTo(page: number) {
    t.setPage(page)
    summary.current?.focus()
  }
  const direction = t.sort?.direction === 'ascending' ? '오름차순' : '내림차순'
  return (
    <section className="book-desk" aria-label={caption} tabIndex={-1} style={style}>
      <header>
        <h1>{caption}</h1>
        <div role="group" aria-label="보기 방식">
          <button type="button" aria-pressed={view === 'cards'} onClick={() => switchView('cards')}>카드</button>
          <button type="button" aria-pressed={view === 'list'} onClick={() => switchView('list')}>목록</button>
        </div>
      </header>
      {t.status === 'error' ? <p role="alert">{t.error}</p>
        : t.status === 'loading' ? <p role="status">불러오는 중…</p>
        : <div key={t.viewKey}>
          <div className="book-tools">
            <label>검색<input type="search" value={t.search}
              onChange={e => t.setSearch(e.currentTarget.value)} /></label>
            {data.columns.map(column => column.filter && (
              <label key={column.id}>{column.title} 필터
                <input value={t.filters.get(column.id) ?? ''}
                  onChange={e => t.setFilter(column.id, e.currentTarget.value)} />
              </label>
            ))}
          </div>
          <div className="book-order" role="group" aria-label="정렬">
            {data.columns.map(column => column.sortable && (
              <button type="button" key={column.id} aria-pressed={t.sort?.id === column.id}
                onClick={() => t.toggleSort(column.id)}>
                {column.title} {t.sort?.id === column.id ? direction : '정렬'}
              </button>
            ))}
          </div>
          <p role="status" ref={summary} tabIndex={-1}>
            {t.total ? `총 ${t.total}건 · ${t.page} / ${t.pageCount} 페이지` : '조건에 맞는 도서가 없습니다.'}
            {t.sort && ' · ' + data.columns.find(c => c.id === t.sort?.id)?.title + ' ' + direction}
          </p>
          <ul className="book-results" data-view={view}>
            {t.visibleRows.map(({ key, row }) => (
              <li key={key}>
                <BookTitle row={row} covers={covers} />
                <span><small>{row.id}</small>{columns !== 'short' && ' · ' + row.genre}</span>
                {columns === 'full' && <span>{row.price.toLocaleString('ko-KR')}원</span>}
                <Stock stock={row.stock} />
              </li>
            ))}
          </ul>
          {t.total > 0 && <nav aria-label={caption + ' 페이지 이동'}>
            <button type="button" disabled={t.page === 1} onClick={() => goTo(t.page - 1)}>이전</button>
            <button type="button" disabled={t.page === t.pageCount} onClick={() => goTo(t.page + 1)}>다음</button>
          </nav>}
        </div>}
      <Recovery {...props} />
    </section>
  )
}
