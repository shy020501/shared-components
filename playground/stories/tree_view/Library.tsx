import { TreeView } from '@shared-components/tree-view'
import type { CSSProperties } from 'react'
import { queryLimit } from '../../fixtures/tree_view/shelves'
import { limitText } from '../../shared/text'

type Shelf = { id: string; name: string; parent: string; level: number; path: string }
type LibraryProps = {
  shelves: Shelf[]
  depth: number
  query: string
  expanded: string[]
  selected: string[]
  multiple: boolean
  expandOnClick: boolean
  disabled: boolean
  custom: boolean
  renderer: 'path' | 'count'
  style: CSSProperties & Record<string, string | undefined>
  search: (query: string) => void
  expand: (expanded: string[]) => void
  select: (selected: string[]) => void
}

export function Library({
  shelves, depth, query, expanded, selected, multiple, expandOnClick, disabled, custom, renderer, style, search, expand, select,
}: LibraryProps) {
  const children = (parent: string) => shelves.filter(item => item.parent === parent && item.level <= depth)
  const locked = (item: Shelf) => disabled && item.id === 'storage'
  const detail = (item: Shelf) => renderer === 'count'
    ? '하위 항목 ' + children(item.id).length + '개'
    : shelves.find(parent => parent.id === item.parent)?.path
  const label = (item: Shelf) => custom
    ? [item.name, detail(item), locked(item) && '잠김'].filter(Boolean).join(' ')
    : item.name
  return (
    <section className="shelf-browser" style={style}>
      <div>
        <label>서가 검색
          <input type="search" value={query} placeholder="분류 또는 도서명"
            onChange={event => search(limitText(event.currentTarget.value, queryLimit))} />
        </label>
        {query && <p>검색을 지우면 이전 펼침 상태로 돌아갑니다.</p>}
        <TreeView label="서점 서가" nodes={children('')}
          getId={item => item.id} getLabel={label} getChildren={item => children(item.id)}
          isDisabled={locked} expandOnClick={expandOnClick}
          filter={custom ? (item, term) => item.name.toLowerCase().includes(term.toLowerCase()) : undefined}
          query={query} multiple={multiple} expanded={expanded} selected={selected}
          onExpandedChange={expand} onSelectionChange={select}
          className={custom ? 'shelf-paths' : undefined}
          renderNode={custom ? ({ node, selected, disabled }) => (
            <span className="shelf-node">
              <span>
                <strong>{node.name}</strong>{' '}
                {detail(node) && <small>{detail(node)}</small>}
              </span>{' '}
              {disabled ? <span>잠김</span> : selected && (
                <svg aria-hidden="true" width="20" height="20" viewBox="0 0 20 20">
                  <path d="M3 10l5 5 9-10" fill="none" stroke="currentColor" strokeWidth="2.5" />
                </svg>
              )}
            </span>
          ) : undefined}
        />
      </div>
      <aside aria-label="선택 결과">
        <div>
          <h2>선택한 서가</h2>
          <button type="button" onClick={() => select([])}>선택 해제</button>
        </div>
        <div aria-live="polite" aria-atomic="true">
          <p>{multiple ? '다중 선택' : '단일 선택'} · {selected.length}개</p>
          <ul>{selected.map(id => <li key={id}>{shelves.find(item => item.id === id)?.path}</li>)}</ul>
        </div>
      </aside>
    </section>
  )
}
