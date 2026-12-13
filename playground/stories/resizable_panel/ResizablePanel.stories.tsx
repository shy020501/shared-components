import type { Meta, StoryObj } from '@storybook/react-vite'
import { defaults, settings, studio, type Settings } from '../../fixtures/resizable_panel/studio'
import { example } from '../../shared/example'
import { Studio } from './Studio'
import { source } from './source'
import './studio.css'

const props = { category: '공개 Props' }
const host = { category: '호스트 · 패널 구성' }
const design = { category: '디자인 · 공개 CSS 변수' }
const range = (min: number, max: number) => ({ type: 'range' as const, min, max, step: 1 })

const meta = {
  id: 'resizable-panel',
  title: '화면 구성/Resizable Panel',
  args: defaults,
  argTypes: {
    orientation: {
      table: props, options: ['horizontal', 'vertical'], description: '패널 배치 방향',
      control: { type: 'inline-radio', labels: { horizontal: '가로', vertical: '세로' } },
    },
    collapsible: { table: props, control: 'boolean', description: '첫 패널 접기 허용. 분할선에서 Enter로도 전환합니다.' },
    min: { table: props, control: range(5, 35), description: '첫 패널을 펼쳤을 때 최소 비율(%)' },
    max: { table: props, control: range(40, 80), description: '첫 패널 최대 비율(%). 나머지 패널에 각각 10% 이상을 남깁니다.' },
    panelCount: {
      table: host, options: [2, 3], control: 'inline-radio',
      description: '세 번째 패널에 제작 메모를 표시합니다.',
    },
    initial: {
      table: host, control: range(5, 80),
      description: '첫 패널 초기 비율(%)을 최소·최대 안으로 맞추고 나머지를 균등 배분합니다. 개수·초기값·한도·접기 허용 변경 시 저장 비율과 배치를 초기화합니다.',
    },
    height: { table: design, control: range(18, 42), description: '접기 버튼을 포함한 높이(rem). Reset controls로 기본값을 복원하세요.' },
    handle: { table: { disable: true } },
    tone: { table: { disable: true } },
  },
  render(args, context) {
    const options = settings(args, context.id === 'resizable-panel--custom')
    return <Studio {...options} />
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  name: '기본 · 취재 노트',
  parameters: example<Settings>('resizable_panel', '기록을 선택하고 분할선을 드래그하거나 방향키로 읽기 폭을 조절하세요.', args => source(args, false)),
}

export const Custom: Story = {
  name: '맞춤 · 방송 대본 편집',
  args: studio,
  argTypes: {
    handle: {
      table: { ...props, disable: false }, options: ['ratio', 'arrows'], description: 'renderHandle에 표시할 장식',
      control: { type: 'inline-radio', labels: { ratio: '앞 패널 비율', arrows: '방향 화살표' } },
    },
    tone: {
      table: { ...design, disable: false }, options: ['indigo', 'pine'], description: '분할선과 초점 강조색',
      control: { type: 'inline-radio', labels: { indigo: '인디고', pine: '솔잎' } },
    },
  },
  parameters: example<Settings>('resizable_panel', '비율을 저장한 뒤 분할선을 옮기고 저장한 비율로 복원하세요.', args => source(args, true)),
}
