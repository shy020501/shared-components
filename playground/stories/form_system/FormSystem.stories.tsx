import type { Meta, StoryObj } from '@storybook/react-vite'
import { defaults, settings, type Args } from '../../fixtures/form_system/settings'
import { example } from '../../shared/example'
import { PrintOrder } from './PrintOrder'
import './print.css'

const host = { category: '호스트 · 필드와 등록 규칙' }
const simulation = { category: '시뮬레이션 · onSubmit' }
const meta = {
  title: '입력/Form System',
  id: 'form-system',
  args: defaults,
  argTypes: {
    title: { table: { category: '공개 Props · defaultValues' }, control: 'text',
      description: '초기 작업명(40자 이내). 초기값·필드·규칙·모의 응답을 바꾸면 새 폼을 엽니다.' },
    stock: { table: host, control: 'boolean', description: '용지 선택 필드를 추가합니다.' },
    minimum: { table: host, control: { type: 'range', min: 1, max: 100, step: 1 },
      description: 'register로 검증할 최소 수량(부). 숫자를 비우면 이전 값이 남을 수 있습니다. 기본값은 Reset controls로 복원하세요.' },
    columns: { table: { category: '디자인 · 호스트' }, control: 'boolean',
      description: '여유 폭에 맞춰 입력 항목을 나란히 배치합니다.' },
    gap: { table: { category: '디자인 · 공개 CSS 변수' },
      control: { type: 'range', min: 8, max: 32, step: 2 }, description: '--sc-form-gap 간격(px)' },
    delay: { table: simulation, control: { type: 'range', min: 250, max: 3000, step: 50 },
      description: '로컬 응답 대기 시간(ms)' },
    failFirst: { table: simulation, control: 'boolean', description: '검증 통과 후 첫 제출만 실패합니다.' },
  },
  render(args, context) {
    const config = settings(args, context.id === 'form-system--custom')
    const { title, stock, minimum, delay, failFirst } = config
    return <PrintOrder key={JSON.stringify([title, stock, minimum, delay, failFirst])} {...config} />
  },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<typeof meta>

const files = import.meta.glob<string>(['./PrintOrder.tsx', './print.css'], {
  eager: true, query: '?raw', import: 'default',
})

function source(args: Args, custom: boolean) {
  return `${files['./PrintOrder.tsx']}
const settings: Settings = ${JSON.stringify(settings(args, custom), null, 2)}

export function Example() {
  return <>
    <PrintOrder {...settings} />
    <style>{\`
${files['./print.css']}\`}</style>
  </>
}`
}

export const Default: Story = {
  name: '기본 · 포스터 인쇄 신청',
  parameters: example<Args>('form_system', '빈 폼을 제출해 첫 오류를 확인하세요. 입력과 접수 내역은 호스트 UI입니다.', args => source(args, false)),
}

export const Custom: Story = {
  name: '맞춤 · 소책자 제작 의뢰',
  args: { title: '골목 산책 지도', stock: true, columns: true, minimum: 30, gap: 20 },
  parameters: example<Args>('form_system', '호스트가 배치한 세 필드를 채우고, 실패한 접수를 다시 시도하세요.', args => source(args, true)),
}
