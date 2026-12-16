import { limitText } from '../../shared/text'
import type { AppLayoutProps } from '@shared-components/app-layout'

export const navigation = [
  { id: 'review', label: '검토 대기', href: '#review' },
  { id: 'scheduled', label: '발행 예약', href: '#scheduled' },
  { id: 'published', label: '발행 완료', href: '#published' },
] as const

export const articles = [
  { id: 'review', title: '바다를 마주한 작은 서점', author: '서윤', kind: '공간', date: '6월 18일', cover: 'sea',
    lead: '동해의 오래된 버스 정류장이 독립 서점으로 다시 문을 열었다.' },
  { id: 'review', title: '도시를 걷는 수집가', author: '이든', kind: '인터뷰', date: '6월 18일', cover: 'city',
    lead: '오래된 간판을 기록하는 사진가의 서울 산책.' },
  { id: 'review', title: '초여름 식탁에 오르는 것들', author: '지수', kind: '생활', date: '6월 19일', cover: 'fruit',
    lead: '제철 과일과 채소로 만드는 한 끼를 소개한다.' },
  { id: 'scheduled', title: '햇빛을 담는 집', author: '은호', kind: '건축', date: '6월 20일', cover: 'city',
    lead: '작은 창과 깊은 처마가 빛을 다루는 방식.' },
  { id: 'scheduled', title: '주말의 섬 여행', author: '하진', kind: '여행', date: '6월 21일', cover: 'sea',
    lead: '첫 배로 들어가 마지막 배로 돌아오는 하루.' },
  { id: 'published', title: '과수원의 아침', author: '가람', kind: '사진', date: '6월 17일', cover: 'fruit',
    lead: '새벽 다섯 시부터 시작하는 농부들의 여름을 담았다.' },
]

export type Settings = {
  activeId: string
  panelPlacement: NonNullable<AppLayoutProps['panelPlacement']>
  breakpointPx?: number
  sidebarWidth: number
  gap: number
  header: boolean
  sidebar: boolean
  publication: string
  order: 'workflow' | 'reverse'
  tone: 'indigo' | 'forest'
  renderer: 'label' | 'count' | 'number'
}

export const defaults: Settings = {
  activeId: 'review', panelPlacement: 'side', breakpointPx: undefined,
  sidebarWidth: 16, gap: 1, header: true, sidebar: true,
  publication: '여백 매거진', order: 'workflow', tone: 'indigo', renderer: 'label',
}

function range(value: number, min: number, max: number, fallback: number) {
  return Number.isFinite(value) && value >= min && value <= max ? value : fallback
}

export function settings(args: Settings, custom: boolean): Settings {
  const label = typeof args.publication === 'string' ? args.publication.trim() : ''
  const breakpoint = args.breakpointPx
  return {
    activeId: navigation.find(item => item.id === args.activeId)?.id ?? defaults.activeId,
    panelPlacement: args.panelPlacement === 'top' ? 'top' : 'side',
    breakpointPx: breakpoint && Number.isSafeInteger(breakpoint) && breakpoint > 0 ? breakpoint : undefined,
    sidebarWidth: range(args.sidebarWidth, 10, 24, defaults.sidebarWidth),
    gap: range(args.gap, 0, 3, defaults.gap),
    header: args.header !== false,
    sidebar: args.sidebar !== false,
    publication: limitText(label, 40) || defaults.publication,
    order: args.order === 'reverse' ? 'reverse' : 'workflow',
    tone: custom && args.tone === 'forest' ? 'forest' : 'indigo',
    renderer: custom && (args.renderer === 'count' || args.renderer === 'number') ? args.renderer : 'label',
  }
}

export function menu({ renderer, order }: Settings) {
  const items = order === 'reverse' ? [...navigation].reverse() : navigation
  return items.map(({ id, label, href }, index) => {
    const marker = renderer === 'number'
      ? String(index + 1).padStart(2, '0')
      : articles.filter(article => article.id === id).length
    return { id, href, title: label, label: renderer === 'label' ? label : `${label} ${marker}` }
  })
}

export function variables({ sidebarWidth, gap, tone }: Settings, custom: boolean) {
  return {
    ...(sidebarWidth !== 16 && { '--sc-app-layout-sidebar-width': `${sidebarWidth}rem` }),
    ...(gap !== 1 && { '--sc-app-layout-gap': `${gap}rem` }),
    ...(custom && {
      '--sc-app-layout-active-color': tone === 'forest' ? '#115746' : 'var(--pg-accent, #4148c6)',
      '--sc-app-layout-active-background': tone === 'forest' ? '#dcf5e8' : 'var(--pg-soft, #ededff)',
      '--sc-app-layout-nav-gap': '0.5rem',
    }),
  }
}
