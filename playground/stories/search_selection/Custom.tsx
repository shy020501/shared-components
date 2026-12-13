import type { CSSProperties } from 'react'
import { SearchSelection } from '@shared-components/search-selection'
import type { Book, FieldProps } from './Shelf'

export function Field({ config, settings }: FieldProps) {
  const { label, items, accent, gap, detail } = settings
  const caption = (book: Book) => detail === 'author' ? book.author : book.genre
  return (
    <div style={{
      '--sc-selection-gap': gap + 'px',
      '--sc-selection-focus': 'var(--pg-accent, #4148c6)',
      '--sc-selection-active': accent,
      '--sc-selection-ink': '#fff',
    } as CSSProperties}>
      <SearchSelection {...config} label={label} items={items} className="club-catalogue"
        filter={config.filter ?? ((book, query) => book.title.includes(query))}
        getLabel={book => book.title + ' ' + (config.isDisabled?.(book) ? '대출 중 (선택 불가)' : caption(book))}
        renderItem={({ item, disabled }) => (
          <span className="club-row">
            <i aria-hidden="true" style={{ backgroundColor: item.color }} />
            <strong>{item.title}</strong>{' '}
            <span>{disabled ? '대출 중' : caption(item)}</span>
          </span>
        )}
        renderTag={({ item }) => <span className="club-tag">{item.title} · {caption(item)}</span>}
        getRemoveLabel={item => item.title + ' · ' + caption(item) + ' 제거'}
      />
    </div>
  )
}
