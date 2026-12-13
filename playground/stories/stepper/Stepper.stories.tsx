import type { Meta, StoryObj } from '@storybook/react-vite'
import { defaults, settings, type Args } from '../../fixtures/stepper/settings'
import { example } from '../../shared/example'
import { Recording, type Config } from './Session'
import './studio.css'

const props = { category: '공개 Props' }
const host = { category: '호스트 · 단계 구성' }
const design = { category: '디자인' }
const simulation = { category: '시뮬레이션 · validate' }
const hidden = { table: { disable: true } }
const tone = {
  table: { ...design, disable: false }, description: '선택 항목의 강조색',
  control: { type: 'inline-radio' as const, labels: { pine: '소나무', grape: '포도' } }, options: ['pine', 'grape'],
}

const meta = {
  title: '입력/Stepper',
  id: 'stepper',
  args: defaults,
  argTypes: {
    orientation: { table: props, options: ['horizontal', 'vertical'], description: '단계 목록 방향',
      control: { type: 'inline-radio', labels: { horizontal: '가로', vertical: '세로' } } },
    finish: { table: props, control: 'text', description: 'messages.finish 완료 버튼 문구(24자 이내)' },
    count: { table: host, control: { type: 'range', min: 2, max: 4, step: 1 },
      description: '기본 단계 수. 3단계부터 마이크, 4단계부터 후반 작업이 추가됩니다. 숫자를 비우면 이전 값이 남을 수 있습니다. 기본값은 Reset controls로 복원하세요.' },
    rehearsal: { table: host, control: 'boolean', description: '리허설 단계 추가. 단계 구성을 바꾸면 선택값은 유지하고 첫 단계로 돌아갑니다.' },
    result: { table: simulation, options: ['pass', 'retry', 'block'], description: '조회 결과·대기 시간을 바꾸면 선택값은 유지하고 첫 단계로 돌아갑니다.',
      control: { type: 'radio', labels: { pass: '통과', retry: '첫 조회 실패', block: '항상 차단' } } },
    delay: { table: simulation, control: { type: 'range', min: 250, max: 3000, step: 50 },
      description: '조회 대기 시간(ms)' },
    gap: { table: design, control: { type: 'range', min: 8, max: 32, step: 2 },
      description: '공개 변수 --sc-stepper-gap(px)' },
    tone: hidden,
    labels: hidden,
  },
  render(args, context) {
    const view = context.id === 'stepper--headless' ? 'headless' : context.id === 'stepper--custom' ? 'custom' : 'default'
    return <Recording {...settings(args, view)} />
  },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<typeof meta>

const files = import.meta.glob<string>(['./Session.tsx', './studio.css'], {
  eager: true, query: '?raw', import: 'default',
})

function parameters(view: Config['view'], hint: string) {
  return example<Args>('stepper', hint, args => `${files['./Session.tsx']}
const settings: Config = ${JSON.stringify(settings(args, view), null, 2)}

export function Example() {
  return <>
    <Recording {...settings} />
    <style>{\`
${files['./studio.css']}\`}</style>
  </>
}`)
}

export const Default: Story = {
  name: '기본 · 녹음 시간 예약',
  parameters: parameters('default', '예약 확인으로 바로 이동해 순차 검증을 확인하세요. 실제 예약은 생성하지 않습니다.'),
}

export const Custom: Story = {
  name: '맞춤 · 리허설 추가 예약',
  args: { orientation: 'vertical', rehearsal: true, gap: 20, finish: '예약 확정' },
  argTypes: {
    tone,
    labels: { table: { ...props, disable: false }, control: 'boolean',
      description: 'renderLabel로 단계 이름 아래에 상태를 표시합니다.' },
  },
  parameters: parameters('custom', '통과한 단계로 돌아가 시간을 변경하세요. 처음부터를 누르면 진행 중인 조회도 취소됩니다.'),
}

export const Headless: Story = {
  name: 'Headless · 녹음 순서 선택',
  args: { count: 4, tone: 'grape', finish: '예약 확정' },
  argTypes: { tone, orientation: hidden, gap: { description: '호스트 영역 사이 간격(px)' } },
  parameters: parameters('headless', 'useStepper로 만든 이동 메뉴에서 단계를 선택하세요. 조회는 이 화면에서만 실행합니다.'),
}
