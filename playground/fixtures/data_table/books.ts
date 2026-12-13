import { limitText } from '../../shared/text'

export const books = [
  { id: 'B01', title: '바다를 건너는 법', genre: '소설', stock: 8, price: 16800 },
  { id: 'B02', title: '골목의 작은 정원', genre: '생활', stock: 2, price: 21000 },
  { id: 'B03', title: '바다 우체국', genre: '소설', stock: 12, price: 15000 },
  { id: 'B04', title: '저녁을 짓는 시간', genre: '생활', stock: 0, price: 18000 },
  { id: 'B05', title: '여름 바다 일기', genre: '여행', stock: 5, price: 14500 },
  { id: 'B06', title: '지도 밖의 섬', genre: '여행', stock: 3, price: 19800 },
  { id: 'B07', title: '바다의 편지', genre: '소설', stock: 1, price: 13000 },
  { id: 'B08', title: '식탁 위의 사계절', genre: '생활', stock: 9, price: 22000 },
  { id: 'B09', title: '다시 만난 바다', genre: '소설', stock: 6, price: 15800 },
  { id: 'B10', title: '목요일의 기차', genre: '여행', stock: 11, price: 18000 },
  { id: 'B11', title: '바다 옆 책방', genre: '소설', stock: 4, price: 14700 },
  { id: 'B12', title: '베란다 텃밭', genre: '생활', stock: 2, price: 23500 },
  { id: 'B13', title: '연필과 노트', genre: '생활', stock: 7, price: 12500 },
  { id: 'B14', title: '아침 산책', genre: '여행', stock: 15, price: 15800 },
  { id: 'B15', title: '늦가을 우산', genre: '소설', stock: 0, price: 17000 },
  { id: 'B16', title: '북쪽 마을에서', genre: '여행', stock: 8, price: 19000 },
  { id: 'B17', title: '작은 집 수리법', genre: '생활', stock: 5, price: 21500 },
  { id: 'B18', title: '해 질 무렵', genre: '소설', stock: 10, price: 16000 },
]

export type Mode = 'default' | 'custom' | 'headless'
export type Settings = {
  rowCount: number
  columns: 'short' | 'standard' | 'full'
  pageSize: number
  caption: string
  state: 'ready' | 'loading' | 'empty' | 'error'
  sortable: boolean
  filters: boolean
  padding: number
  tone: 'indigo' | 'pine'
  covers: boolean
  view: 'cards' | 'list'
}

export const defaults: Settings = {
  rowCount: books.length, columns: 'standard', pageSize: 10, caption: '동네 서점 재고',
  state: 'ready', sortable: true, filters: true, padding: 10, tone: 'indigo', covers: true, view: 'cards',
}

function integer(value: number, min: number, max: number, fallback: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback
}

export function settings(args: Settings, mode: Mode): Settings {
  const caption = typeof args.caption === 'string' ? args.caption.trim() : ''
  return {
    rowCount: integer(args.rowCount, 1, books.length, defaults.rowCount),
    pageSize: integer(args.pageSize, 1, books.length, mode === 'default' ? 10 : 6),
    columns: args.columns === 'short' || args.columns === 'full' ? args.columns : 'standard',
    caption: limitText(caption, 40) || defaults.caption,
    state: ['loading', 'empty', 'error'].includes(args.state) ? args.state : 'ready',
    sortable: args.sortable !== false,
    filters: args.filters !== false,
    padding: integer(args.padding, 4, 20, defaults.padding),
    tone: args.tone === 'pine' ? 'pine' : 'indigo',
    covers: mode !== 'default' && args.covers !== false,
    view: args.view === 'list' ? 'list' : 'cards',
  }
}

export function styleFor({ padding, tone }: Settings, mode: Mode) {
  const accent = tone === 'pine' ? 'light-dark(#09614b, #83e2c6)' : 'var(--book-accent)'
  if (mode === 'headless') return { '--book-space': padding + 'px', '--book-ink': accent }
  return {
    ...(padding !== 10 && { '--sc-data-table-padding': padding + 'px' }),
    ...(mode === 'custom' && {
      '--sc-data-table-border': 'var(--book-line)',
      '--sc-data-table-accent': accent,
      '--book-ink': accent,
    }),
  }
}
