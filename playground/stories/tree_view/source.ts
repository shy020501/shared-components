import { queryLimit, settings, styleFor, type Settings } from '../../fixtures/tree_view/shelves'
import text from '../../shared/text.ts?raw'

const files = import.meta.glob<string>(['./Library.tsx', './library.css'], {
  eager: true, query: '?raw', import: 'default',
})

export function source(args: Settings, custom: boolean) {
  const options = settings(args)
  const { shelves, depth, query, selected, expanded, multiple, disabled, renderer } = options
  const lines = files['./Library.tsx'].split(/\r?\n/)
  const imports = lines.filter(line => line.startsWith('import ') && !line.includes("from '."))
  const body = lines.filter(line => !line.startsWith('import '))
  return `import { useState } from 'react'
${imports.join('\n')}

export function ShelfExample() {
  const [query, search] = useState(${JSON.stringify(query)})
  const [expanded, expand] = useState<string[]>(${JSON.stringify(expanded)})
  const [selected, select] = useState<string[]>(${JSON.stringify(selected)})
  return <>
    <Library shelves={shelves} depth={${depth}} query={query} expanded={expanded} selected={selected}
      multiple={${multiple}} expandOnClick={${options.expandOnClick}} disabled={${disabled}} custom={${custom}} renderer="${renderer}"
      style={${JSON.stringify(styleFor(options, custom))}}
      search={search} expand={expand} select={select} />
    <style>{styles}</style>
  </>
}

const queryLimit = ${queryLimit}
${text.replace('export function', 'function').trim()}
${body.join('\n')}
const shelves = [
  ${shelves.map(shelf => JSON.stringify(shelf)).join(',\n  ')}
]

const styles = \`${files['./library.css']}\``
}
