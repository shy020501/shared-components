import { limitText } from '../../shared/text'

const tasks = [
  ['봄호 표지 시안', '윤서', '디자인', '3.04'],
  ['동네 서점 지도', '이안', '취재', '3.05'],
  ['작가 인터뷰 교정', '수빈', '편집', '3.05'],
  ['필름 사진 선별', '하람', '사진', '3.06'],
  ['구독 안내 문구', '지오', '편집', '3.07'],
  ['목차 레이아웃', '윤서', '디자인', '3.07'],
  ['인쇄 견적 확인', '수빈', '제작', '3.08'],
  ['책갈피 색 교정', '윤서', '제작', '3.08'],
  ['발송 명단 검토', '하람', '배송', '3.09'],
  ['입고 공지 작성', '이안', '홍보', '3.10'],
  ['뉴스레터 편집', '지오', '홍보', '3.10'],
  ['서점별 배송', '하람', '배송', '3.11'],
].map(([title, owner, field, due]) => ({ title, owner, field, due }))

export type Settings = {
  groupCount: number
  itemCount: number
  emptyLast: boolean
  crossGroup: boolean
  lockCover: boolean
  column: number
  gap: number
  title: string
  handle: 'grip' | 'text'
  overlay: 'detail' | 'title'
  tone: 'pine' | 'violet'
}

export const defaults: Settings = {
  groupCount: 1, itemCount: 4, emptyLast: true, crossGroup: true, lockCover: false,
  column: 16, gap: 12, title: '봄호 제작 순서', handle: 'grip', overlay: 'detail', tone: 'pine',
}

export const board: Settings = {
  ...defaults, title: '봄호 작업 보드', groupCount: 3, itemCount: 4, column: 18, gap: 10,
}

function integer(value: number, min: number, max: number, fallback: number) {
  return Number.isSafeInteger(value) && value >= min && value <= max ? value : fallback
}

export function settings(args: Settings, custom: boolean) {
  const fallback = custom ? board : defaults
  const count = integer(args.groupCount, 1, 4, fallback.groupCount)
  const cards = tasks.slice(0, integer(args.itemCount, 1, tasks.length, fallback.itemCount))
  const names = count === 1 ? ['작업 순서'] : ['할 일', '진행 중', '검토', '완료']
  const filled = count > 1 && args.emptyLast !== false ? count - 1 : count
  const initial = names.slice(0, count).map((id, index) => ({
    id, items: cards.filter((_, i) => i % filled === index).map(task => task.title),
  }))
  const column = integer(args.column, 12, 26, fallback.column)
  const gap = integer(args.gap, 6, 24, fallback.gap)
  const violet = args.tone === 'violet'
  const title = typeof args.title === 'string' ? args.title.trim() : ''
  return {
    initial, title: limitText(title, 40) || fallback.title,
    crossGroup: count === 1 || args.crossGroup !== false,
    locked: args.lockCover === true ? tasks[0].title : null,
    style: {
      ...(column !== 16 && count > 1 && { '--sc-dd-column': column + 'rem' }),
      ...(gap !== 12 && { '--sc-dd-gap': gap + 'px' }),
      ...(custom && {
        '--sc-dd-accent': violet ? '#563c95' : '#126353',
        '--sc-dd-surface': violet ? '#f2eefb' : '#edf5f2',
      }),
    },
    cards, grip: args.handle !== 'text', detail: args.overlay !== 'title',
  }
}
