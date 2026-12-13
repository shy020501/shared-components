import type { Meta, StoryObj } from '@storybook/react-vite'
import { useArgs } from 'storybook/preview-api'
import { defaults, navigation, type Settings } from '../../fixtures/app_layout/desk'
import { example } from '../../shared/example'
import { Desk } from './Desk'
import { source } from './source'

const props = { category: '공개 Props' }
const design = { category: '디자인 · 공개 CSS 변수' }
const slots = { category: '호스트 · 슬롯 구성' }

const meta = {
  title: '화면 구성/Application Layout',
  id: 'app-layout',
  args: defaults,
  argTypes: {
    panelPlacement: {
      control: 'inline-radio', options: ['side', 'top'], table: props,
      description: '넓은 화면에서 탐색을 옆이나 위에 배치합니다.',
    },
    breakpointPx: {
      type: 'number', control: { type: 'number', min: 1, step: 1 },
      table: { ...props, defaultValue: { summary: '48rem' } },
      description: '메뉴를 펼칠 최소 폭(px, 1 이상). 빈칸에는 이전 값이 유지될 수 있습니다. Reset controls로 48rem을 복원하세요.',
    },
    activeId: {
      control: { type: 'select', labels: Object.fromEntries(navigation.map(item => [item.id, item.label])) },
      options: navigation.map(item => item.id), table: props,
      description: '메뉴를 선택하면 현재 원고 목록이 바뀝니다.',
    },
    sidebarWidth: {
      if: { arg: 'panelPlacement', eq: 'side' },
      control: { type: 'range', min: 10, max: 24, step: 1 }, table: design,
      description: '넓은 화면의 사이드바 폭(rem). 전체의 40% 이내입니다.',
    },
    gap: {
      control: { type: 'range', min: 0, max: 3, step: 0.25 }, table: design,
      description: '영역 사이 간격(rem)',
    },
    header: { control: 'boolean', table: slots, description: '매거진 헤더' },
    publication: { if: { arg: 'header' }, control: 'text', table: slots, description: '매거진 이름(최대 40자)' },
    sidebar: { control: 'boolean', table: slots, description: '탐색 다음에 보조 정보 표시' },
    order: {
      table: slots, description: 'navigation 메뉴 순서', options: ['workflow', 'reverse'],
      control: { type: 'inline-radio', labels: { workflow: '검토부터', reverse: '완료부터' } },
    },
    tone: { table: { disable: true } },
    renderer: { table: { disable: true } },
  },
  render(args, context) {
    const [, updateArgs] = useArgs<Settings>()
    return <Desk args={args} custom={context.id === 'app-layout--custom'} navigate={activeId => updateArgs({ activeId })} />
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  name: '기본 · 원고 관리',
  parameters: example<Settings>('app_layout', '메뉴에서 원고의 발행 단계를 선택하세요.', args => source(args, false)),
}

export const Custom: Story = {
  name: '맞춤 · 표지 편집',
  args: { renderer: 'count', panelPlacement: 'top' },
  argTypes: {
    tone: {
      table: { ...design, disable: false }, description: '현재 메뉴의 글자·배경 색상',
      options: ['indigo', 'forest'],
      control: { type: 'inline-radio', labels: { indigo: '인디고', forest: '포레스트' } },
    },
    renderer: {
      table: { ...slots, disable: false },
      description: 'renderNavigationItem 프리셋',
      control: { type: 'inline-radio', labels: { label: '이름', count: '원고 수', number: '순번' } },
      options: ['label', 'count', 'number'],
    },
  },
  parameters: example<Settings>('app_layout', '단계별 첫 원고와 탐색 항목의 숫자를 비교하세요.', args => source(args, true)),
}
