import type { CSSProperties } from 'react'
import { useSearchSelection } from '@shared-components/search-selection'
import type { FieldProps } from './Shelf'

export function Field({ config, settings }: FieldProps) {
  const { items, label, gap, accent } = settings
  const state = useSearchSelection({
    ...config, items,
    filter: config.filter ?? ((book, query) => book.title.includes(query)),
    getLabel: book => book.title + ' ' + book.author + ' · ' + book.genre
      + (config.value.includes(book) ? ' 선택됨' : '')
      + (config.isDisabled?.(book) ? ' 대출 중 · 선택 불가' : ''),
    getRemoveLabel: book => book.title + ' 제외',
  })
  const message = {
    ready: state.options.length + '권', empty: '검색 결과 없음',
    loading: '검색 중', error: '검색어를 바꿔 주세요.',
  }[state.status]
  return (
    <div className="club-board" style={{ '--club-accent': accent, gap } as CSSProperties}>
      <label htmlFor={state.inputProps.id}>{label}</label>
      <input {...state.inputProps} placeholder="예: 바다" />
      <span role="status">{state.showStatus && message}</span>
      <ul {...state.listProps} aria-label={label} style={{ gap }}>
        {state.options.map(book => {
          const option = state.getOptionProps(book)
          return (
            <li key={book.title} {...option} data-active={state.activeId === book.title}>
              <strong>{book.title}</strong>{' '}
              <span>{book.author} · {book.genre}</span>{' '}
              {option['aria-selected'] && <b>선택됨 </b>}
              {option['aria-disabled'] && <b>대출 중 · 선택 불가</b>}
            </li>
          )
        })}
      </ul>
      <div className="club-picks" style={{ gap }}>
        {config.value.map(book => (
          <button key={book.title} {...state.getRemoveProps(book)}>{book.title} 제외</button>
        ))}
      </div>
    </div>
  )
}
