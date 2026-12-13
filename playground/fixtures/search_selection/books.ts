import { limitText } from '../../shared/text'

export const books = [
  ['바다의 문장', '윤여름', '산문', '#205b82'],
  ['느린 정원', '한겨울', '소설', '#276452'],
  ['여름의 지도', '이솔', '여행', '#a54327'],
  ['바다 우체국', '최은', '소설', '#39458c'],
  ['도시의 나무', '민재', '생태', '#356453'],
  ['작은 바다', '이솔', '시', '#1e5e73'],
  ['새벽 열차', '하연', '소설', '#674f81'],
  ['여름 식탁', '은유', '요리', '#9d4921'],
  ['정원의 시간', '민재', '산문', '#316438'],
  ['어느 섬의 기록', '한겨울', '여행', '#324a80'],
  ['밤의 지도', '윤여름', '시', '#54337e'],
  ['물결을 읽는 법', '최은', '과학', '#176271'],
].map(([title, author, genre, color], index) => ({ title, author, genre, color, loaned: index % 4 === 1 }))

const catalogues = books.map((_, i) => books.slice(0, i + 1))

export const policies = ['contains', 'prefix', 'author'] as const
export const responses = ['normal', 'error', 'race'] as const
export type Settings = {
  label: string
  count: number
  multiple: boolean
  filter: typeof policies[number]
  isDisabled: boolean
  stacked: boolean
  width: number
  gap: number
  accent: 'iris' | 'pine'
  detail: 'author' | 'genre'
  delay: number
  response: typeof responses[number]
}

export const defaults: Settings = {
  label: '책 제목', count: 8, multiple: false, filter: 'contains', isDisabled: false,
  stacked: false, width: 56, gap: 10, accent: 'pine', detail: 'author', delay: 600, response: 'normal',
}

function limit(input: number, min: number, max: number, fallback: number) {
  return Number.isFinite(input) ? Math.min(max, Math.max(min, Math.round(input))) : fallback
}

export function options(args: Settings, field: string) {
  const label = typeof args.label === 'string' ? limitText(args.label.trim(), 36) : ''
  return {
    label: label || defaults.label,
    initial: field === 'Headless' ? 2 : field === 'Custom' ? 1 : 0,
    items: catalogues[limit(args.count, 1, books.length, defaults.count) - 1],
    multiple: args.multiple === true,
    filter: policies.find(item => args.filter === item) ?? defaults.filter,
    isDisabled: args.isDisabled === true,
    stacked: args.stacked === true,
    width: limit(args.width, 32, 72, defaults.width),
    gap: limit(args.gap, 4, 20, defaults.gap),
    accent: args.accent === 'iris' ? '#5141ad' : '#12634f',
    detail: args.detail === 'genre' ? 'genre' as const : 'author' as const,
    delay: limit(args.delay, 100, 2000, defaults.delay),
    response: responses.find(item => args.response === item) ?? defaults.response,
  }
}
