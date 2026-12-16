import { limitText } from '../../shared/text'

const catalog = [
  ['fiction', '문학', ''],
  ['novel', '소설', 'fiction'],
  ['korean', '한국 소설', 'novel'],
  ['sea', '바다 우체국', 'korean'],
  ['island', '바다의 편지', 'korean'],
  ['world', '세계 소설', 'novel'],
  ['poetry', '시집', 'fiction'],
  ['essay', '에세이', 'fiction'],
  ['trip', '여행', ''],
  ['local', '국내 여행', 'trip'],
  ['coast', '여름 바다 일기', 'local'],
  ['rail', '목요일의 기차', 'local'],
  ['foreign', '해외 여행', 'trip'],
  ['life', '생활', ''],
  ['food', '요리', 'life'],
  ['garden', '정원', 'life'],
  ['storage', '보존 서가', ''],
]

const paths = new Map<string, string[]>()
const shelves = catalog.map(([id, name, parent]) => {
  const path = [...(paths.get(parent) ?? []), name]
  paths.set(id, path)
  return { id, name, parent, level: path.length, path: path.join(' / ') }
})

export const queryLimit = 60
export const branches = ['fiction', 'novel', 'korean', 'trip', 'local', 'life']
export const labels = Object.fromEntries(catalog.map(([id, name]) => [id, name]))
export type Settings = {
  depth: number
  expanded: string[]
  selected: string[]
  multiple: boolean
  expandOnClick: boolean
  disabled: boolean
  query: string
  indent: number
  padding: number
  renderer: 'path' | 'count'
  tone: 'blue' | 'pine'
}

export const defaults: Settings = {
  depth: 4, expanded: ['fiction', 'novel', 'korean'], selected: ['novel'],
  multiple: false, expandOnClick: false, disabled: true, query: '', indent: 20, padding: 6, renderer: 'path', tone: 'pine',
}

function integer(value: number, min: number, max: number, fallback: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback
}

function ids(value: string[], valid: string[], fallback: string[]) {
  return Array.isArray(value) ? [...new Set(value.filter(id => valid.includes(id)))] : fallback
}

export function settings(args: Settings) {
  const depth = integer(args.depth, 2, 4, defaults.depth)
  const multiple = args.multiple === true
  const valid = shelves.map(item => item.id)
  const selected = ids(args.selected, valid, defaults.selected)
  return {
    shelves, depth, multiple, expandOnClick: args.expandOnClick === true,
    selected: multiple ? selected : selected.slice(0, 1),
    expanded: ids(args.expanded, branches, defaults.expanded),
    disabled: args.disabled !== false,
    query: typeof args.query === 'string' ? limitText(args.query, queryLimit) : '',
    renderer: args.renderer === 'count' ? 'count' as const : 'path' as const,
    indent: integer(args.indent, 8, 32, defaults.indent),
    padding: integer(args.padding, 4, 16, defaults.padding),
    tone: args.tone === 'blue' ? 'blue' : 'pine',
  }
}

export function styleFor({ indent, padding, tone }: ReturnType<typeof settings>, custom: boolean) {
  return {
    ...(indent !== 20 && { '--sc-tree-indent': indent + 'px' }),
    ...(padding !== 6 && { '--sc-tree-padding': padding + 'px' }),
    ...(custom && {
      '--sc-tree-selected': tone === 'pine' ? '#dff5ea' : '#e7eaff',
      '--sc-tree-accent': tone === 'pine' ? '#116049' : '#3947ad',
    }),
  }
}
