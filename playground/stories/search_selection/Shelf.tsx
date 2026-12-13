import { useState, type ComponentType } from 'react'
import type { SearchSelectionConfig } from '@shared-components/search-selection'
import type { options } from '../../fixtures/search_selection/books'

type Settings = ReturnType<typeof options>
export type Book = Settings['items'][number]
export type FieldProps = {
  settings: Settings
  config: Omit<SearchSelectionConfig<Book>, 'search' | 'items'>
}

export function Shelf({ settings, Field }: { settings: Settings; Field: ComponentType<FieldProps> }) {
  const { items, filter, multiple, isDisabled, width } = settings
  const [value, onChange] = useState<Book[]>(() =>
    items.filter(book => !book.loaned).slice(0, multiple ? settings.initial : Math.min(settings.initial, 1)))
  const [revision, reset] = useState(0)
  const config: FieldProps['config'] = {
    getId: book => book.title,
    getLabel: book => book.title,
    multiple, value, onChange,
    isDisabled: isDisabled ? book => book.loaned : undefined,
    filter: filter === 'prefix' ? (book, query) => book.title.startsWith(query)
      : filter === 'author' ? (book, query) => book.title.includes(query) || book.author.includes(query)
      : undefined,
  }
  return (
    <section className="club-shelf" style={{ maxWidth: width + 'rem' }}>
      <header>
        <div>
          <small>목요 독서회 · 7월 9일</small>
          <h1>다음 모임의 책</h1>
        </div>
        <button type="button" onClick={() => { onChange([]); reset(n => n + 1) }}>초기화</button>
      </header>
      <div className="club-columns" data-stacked={settings.stacked}>
        <div>
          <p>{items.length}권 중 {multiple ? '여러 권' : '한 권'} 선택 · {
            filter === 'author' ? '제목 또는 저자' : filter === 'prefix' ? '제목 앞부분' : '제목 일부'
          }로 검색</p>
          <Field key={revision} config={config} settings={settings} />
        </div>
        <section className="club-stack" aria-live="polite">
          <h2>{value.length ? '선택한 책 ' + value.length + '권' : '이달의 추천 도서'}</h2>
          {(value.length ? value : items.slice(0, 3)).map(book => (
            <div key={book.title}>
              <span aria-hidden="true" style={{ backgroundColor: book.color }} />
              <div>
                <strong>{book.title}</strong>
                <small>{book.author} · {book.genre}{book.loaned && isDisabled && ' · 대출 중'}</small>
              </div>
            </div>
          ))}
        </section>
      </div>
    </section>
  )
}
