import { books, settings, styleFor, type Mode, type Settings } from '../../fixtures/data_table/books'

const files = import.meta.glob<string>(['./Books.tsx', './BookShelf.tsx', './Inventory.tsx', './books.css'], {
  eager: true, query: '?raw', import: 'default',
})

// Keep the TSX and scoped styles in the clipboard identical to the running example.
export function source(args: Settings, mode: Mode) {
  const options = settings(args, mode)
  const { rowCount, caption, columns, pageSize, filters, sortable, covers, state, view } = options
  const headless = mode === 'headless'
  const screen = files[headless ? './BookShelf.tsx' : './Inventory.tsx']
  const lines = [screen, files['./Books.tsx']].join('\n').split(/\r?\n/)
  const imports = lines.filter(line => line.startsWith('import ') && !line.includes("from './Books'"))
  const body = lines.filter(line => !line.startsWith('import '))
  const data = books.slice(0, rowCount).map(book => JSON.stringify(book)).join(',\n  ')
  const vars = JSON.stringify(styleFor(options, mode))
  return `import { useState } from 'react'
${imports.join('\n')}

// Controls의 설정으로 시작합니다. 검색·필터·정렬과 현재 페이지는 실행 중에만 유지됩니다.
export function BookExample() {
  const [state, setState] = useState<InventoryProps['options']['state']>('${state}')${headless ? `
  const [view, setView] = useState<View>('${view}')` : ''}
  return <>
    <${headless ? 'BookShelf switchView={setView}' : 'Inventory custom={' + (mode === 'custom') + '}'}
      books={books} recover={() => setState('ready')}
      options={{
        caption: ${JSON.stringify(caption)}, columns: '${columns}', pageSize: ${pageSize},
        filters: ${filters}, sortable: ${sortable}, covers: ${covers}, state${headless ? ', view' : ''},
      }}
      style={${vars}} />
    <style>{styles}</style>
  </>
}
${body.join('\n')}
const books = [
  ${data}
]

const styles = \`${files['./books.css']}\``
}
