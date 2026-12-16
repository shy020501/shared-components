import type { Meta, StoryObj } from '@storybook/react-vite'
import { defaults, settings, type Args } from '../../fixtures/date_time_picker/settings'
import { example } from '../../shared/example'
import { Rental } from './Rental'
import './rental.css'

const props = { category: '공개 Props' }
const date = { arg: 'mode', neq: 'time' }
const time = { arg: 'mode', eq: 'time' }
const meta = {
  title: '입력/Date & Time Picker',
  id: 'date-time-picker',
  args: defaults,
  argTypes: {
    mode: { table: props, control: 'inline-radio', options: ['date', 'range', 'time'],
      description: '날짜·기간·시각을 전환하면 호스트가 해당 모드의 예제 값을 엽니다.' },
    locale: { table: props, control: 'inline-radio', options: ['ko-KR', 'en-US'],
      description: '달력·동작·안내 언어. 시각 입력은 브라우저 설정을 따릅니다.' },
    label: { table: props, control: 'text', description: '열기 버튼과 입력 영역 이름(30자 이내)' },
    min: { table: props, if: date, control: 'select', options: [defaults.min, '2027-04-08'], description: '첫 대관일(포함)' },
    max: { table: props, if: date, control: 'select', options: [defaults.max, '2027-04-22'], description: '마지막 대관일(포함)' },
    earliest: { table: props, if: time, control: 'select', options: [defaults.earliest, '10:00'], description: 'min 시작 시각(포함)' },
    latest: { table: props, if: time, control: 'select', options: [defaults.latest, '16:00'], description: 'max 종료 시각(포함)' },
    closed: { table: { category: '호스트 · isDisabled' }, control: 'boolean',
      description: '4월 14일 또는 12:00~12:59를 제외합니다. 제약을 바꾸면 초안을 닫고, 마지막 적용값이 새 조건을 벗어났는지 표시합니다.' },
    width: { table: { category: '디자인 · 호스트' }, control: { type: 'range', min: 18, max: 24, step: 1 },
      description: '대관 화면의 최대 내용 폭(rem). 숫자를 비우면 이전 값이 남을 수 있습니다. 기본값은 Reset controls로 복원하세요.' },
    layout: { table: { disable: true } },
    tone: { table: { disable: true } },
  },
  render(args, context) {
    const config = settings(args, context.id === 'date-time-picker--custom')
    return <Rental key={config.mode} {...config} />
  },
} satisfies Meta<Args>
export default meta
type Story = StoryObj<typeof meta>

const files = import.meta.glob<string>(['./Rental.tsx', './rental.css'], {
  eager: true, query: '?raw', import: 'default',
})
function parameters(custom: boolean, hint: string) {
  return example<Args>('date_time_picker', hint, args => `${files['./Rental.tsx']}
const settings: Config = ${JSON.stringify(settings(args, custom), null, 2)}

export function Example() {
  return <>
    <Rental key={settings.mode} {...settings} />
    <style>{\`
${files['./rental.css']}\`}</style>
  </>
}`)
}

export const Default: Story = {
  name: '기본 · 스튜디오 대관일',
  parameters: parameters(false, '일정을 열고 방향키로 이동한 뒤 Enter로 날짜를 고르세요. 적용해야 아래 일정이 바뀝니다.'),
}

export const Custom: Story = {
  name: '맞춤 · 연속 대관 기간',
  args: { mode: 'range', label: '연속 대관' },
  argTypes: {
    layout: { table: { category: '호스트 · renderLayout', disable: false }, options: ['top', 'bottom'],
      control: { type: 'inline-radio', labels: { top: '위', bottom: '아래' } }, description: '동작 버튼 위치와 Tab 순서' },
    tone: { table: { category: '디자인 · 공개 CSS 변수', disable: false }, options: ['forest', 'plum'],
      control: { type: 'inline-radio', labels: { forest: '숲', plum: '자두' } }, description: '--sc-dtp-accent 강조색' },
  },
  parameters: parameters(true, '시작일과 종료일 사이에 휴무일을 넣어 보세요. 비우기 후 일정 저장을 누르면 선택이 해제됩니다.'),
}

export const Time: Story = {
  name: '시각 · 촬영 시작 시간',
  args: { mode: 'time', label: '촬영 시작' },
  parameters: parameters(false, '휴게 시간을 입력한 뒤 다른 시각으로 수정하세요. Escape로 편집을 취소할 수 있습니다.'),
}
