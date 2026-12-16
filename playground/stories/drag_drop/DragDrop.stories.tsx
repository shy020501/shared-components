import type { Meta, StoryObj } from '@storybook/react-vite'
import { board, defaults, settings, type Settings } from '../../fixtures/drag_drop/tasks'
import { example } from '../../shared/example'
import { Tasks } from './Tasks'
import { cardSlots } from './cards'
import { source } from './source'
import './tasks.css'

const host = { category: '호스트 · 작업 목록' }
const policy = { category: '호스트 · canMove 정책' }
const design = { category: '디자인 · 공개 CSS 변수' }
const slot = { category: '공개 Props · 렌더러', disable: false }
const multiple = { arg: 'groupCount', neq: 1 }
const range = (min: number, max: number) => ({ type: 'range' as const, min, max, step: 1 })

const meta = {
  id: 'drag-drop',
  title: '데이터/Drag & Drop',
  args: defaults,
  argTypes: {
    groupCount: {
      table: host, control: range(1, 4), description: '그룹 수. 수량이나 빈 그룹 설정을 바꾸면 처음부터 다시 배치합니다.',
    },
    itemCount: { table: host, control: range(1, 12), description: '작업이 한 화면에 들어오도록 개수를 조절하세요. Reset controls로 기본값을 복원합니다.' },
    emptyLast: { table: host, control: 'boolean', if: multiple, description: '마지막 그룹을 비우고 나머지에 차례로 배치합니다.' },
    title: { table: host, control: 'text', description: '작업 화면 제목(최대 40자)' },
    crossGroup: { table: policy, control: 'boolean', if: multiple, description: '그룹 간 이동 허용' },
    lockCover: { table: policy, control: 'boolean', description: '표지 시안을 직접 옮기는 요청 거부' },
    column: { table: design, control: range(12, 26), if: multiple, description: '열 최소 너비(rem). 공간이 부족하면 줄을 바꿉니다.' },
    gap: { table: design, control: range(6, 24), description: '열과 작업 사이 간격(px)' },
    handle: { table: { disable: true } },
    overlay: { table: { disable: true } },
    tone: { table: { disable: true } },
  },
  render(args, context) {
    const custom = context.id === 'drag-drop--custom'
    const { cards, grip, detail, ...options } = settings(args, custom)
    return <Tasks key={JSON.stringify(options.initial)} {...options}
      slots={custom ? cardSlots(cards, grip, detail) : undefined} />
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  name: '기본 · 제작 순서 정렬',
  parameters: example<Settings>('drag_drop', '이동 버튼으로 정렬하세요. 자동 스크롤은 지원하지 않으니 화면 밖으로 옮길 때는 방향키를 쓰세요.', args => source(args, false)),
}

export const Custom: Story = {
  name: '맞춤 · 편집팀 작업 보드',
  args: board,
  argTypes: {
    handle: {
      table: slot, options: ['grip', 'text'], description: 'renderHandle 내용',
      control: { type: 'inline-radio', labels: { grip: '점 손잡이', text: '기본 문구' } },
    },
    overlay: {
      table: slot, options: ['detail', 'title'], description: 'renderOverlay 미리보기',
      control: { type: 'inline-radio', labels: { detail: '출발 그룹과 담당자', title: '제목만' } },
    },
    tone: {
      table: { ...design, disable: false }, options: ['pine', 'violet'], description: '열 배경과 핸들 강조색',
      control: { type: 'inline-radio', labels: { pine: '솔잎', violet: '보라' } },
    },
  },
  parameters: example<Settings>('drag_drop', '손잡이를 빈칸까지 끌어 보세요. 자동 스크롤은 지원하지 않으니 화면 밖으로 옮길 때는 방향키를 쓰세요.', args => source(args, true)),
}
