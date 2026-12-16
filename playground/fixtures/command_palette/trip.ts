import { limitText } from '../../shared/text'

export const stops = [
  { title: '해안 산책로', time: '09:30', note: '등대까지 걸어가며 바다가 보이는 지점을 기록하기.' },
  { title: '오래된 책방', time: '13:00', note: '창가에서 여행 에세이를 읽고 엽서 고르기.' },
  { title: '노을 전망대', time: '18:40', note: '해 지기 30분 전, 서쪽 데크에서 만나기.' },
]

const actions = [
  { id: 'next', label: '다음 장소', group: '이동', keywords: ['next', '앞으로'], hint: '다음 일정으로 이동' },
  { id: 'previous', label: '이전 장소', group: '이동', keywords: ['back', '뒤로'], hint: '이전 일정으로 이동' },
  { id: 'pin', label: '책갈피 전환', group: '보기', keywords: ['star', '즐겨찾기'], hint: '현재 장소 표시 또는 해제' },
  { id: 'enlarge', label: '메모 크기 전환', group: '보기', keywords: ['zoom', '확대'], hint: '큰 글씨와 기본 크기 전환' },
]

export const shortcuts = ['default', 'altJ', 'off'] as const
export const runs = ['instant', 'delay', 'fail'] as const
export const locks = ['none', 'first', 'all'] as const
export type Settings = {
  title: string
  commands: 'all' | 'move' | 'view'
  group: boolean
  disabled: typeof locks[number]
  shortcut: typeof shortcuts[number]
  search: 'default' | 'prefix'
  run: typeof runs[number]
  delay: number
  vertical: boolean
  width: number
  accent: 'blue' | 'berry'
  radius: number
  detail: 'hint' | 'keyword'
}

export const defaults: Settings = {
  title: '강릉 여행 수첩', commands: 'all', group: true, disabled: 'none',
  shortcut: 'default', search: 'default', run: 'instant', delay: 900,
  vertical: false, width: 48, accent: 'berry', radius: 12, detail: 'hint',
}

function range(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) ? Math.max(min, Math.min(max, Math.round(value))) : fallback
}

export function options(args: Settings, custom: boolean) {
  const title = typeof args.title === 'string' ? limitText(args.title.trim(), 40) : ''
  const group = args.commands === 'move' ? '이동' : args.commands === 'view' ? '보기' : null
  const shortcut = args.shortcut === 'altJ' ? { alt: true, key: 'j' } : args.shortcut === 'off' ? false : undefined
  const run = runs.find(mode => mode === args.run) ?? 'instant'
  return {
    title: title || defaults.title, stops,
    commands: actions.filter(item => !group || item.group === group).map((action, index) => ({
      ...action, group: args.group === false ? undefined : action.group,
      disabled: args.disabled === 'all' || (index === 0 && args.disabled === 'first'),
    })),
    shortcut: shortcut === false ? false as const : shortcut,
    shortcutName: shortcut === false ? '버튼 전용' : shortcut ? 'Alt + J' : 'Ctrl / ⌘ + K',
    prefix: args.search === 'prefix',
    run, delay: run === 'instant' ? 0 : range(args.delay, 100, 3000, defaults.delay),
    vertical: args.vertical === true,
    width: range(args.width, 30, 68, defaults.width),
    custom,
    accent: args.accent === 'blue' ? '#135ca1' : '#94265b',
    radius: range(args.radius, 0, 22, defaults.radius),
    keyword: args.detail === 'keyword',
  }
}
