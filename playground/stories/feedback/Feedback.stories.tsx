import type { Meta, StoryObj } from '@storybook/react-vite'
import { defaults, settings, type Args } from '../../fixtures/feedback/print'
import { example } from '../../shared/example'
import { PrintDesk } from './PrintDesk'
import './print.css'

const props = { category: '공개 Props · 문구' }
const notice = { category: '공개 ToastOptions · 다음 검사' }
const design = { category: '디자인 · 공개 CSS 변수', disable: false }
const hidden = { table: { disable: true } }

const meta = {
  id: 'feedback',
  title: '피드백/Feedback System',
  args: defaults,
  argTypes: {
    tone: {
      table: notice, control: 'inline-radio', options: ['info', 'success', 'warning', 'error'],
      description: '검사 완료 시점의 tone을 기록과 알림에 적용합니다. error 다음의 재시도는 성공합니다.',
    },
    durationMs: {
      table: notice, control: { type: 'range', min: 0, max: 10000, step: 500 },
      description: '알림 시간(ms). 0은 직접 닫기. 좁거나 낮은 화면에서는 알림이 기록 아래에 표시됩니다. 빈칸에는 값이 남을 수 있어 Reset controls로 복원하세요.',
    },
    message: { table: notice, control: 'text', description: '검사 완료 시점의 문구(90자). 비워 두면 유형별 문구를 씁니다.' },
    confirmLabel: { table: props, control: 'text', description: '기록 삭제 확인 버튼(16자)' },
    emptyTitle: { table: props, control: 'text', description: 'EmptyState 제목(60자)' },
    delay: {
      table: { category: '시뮬레이션' }, control: { type: 'range', min: 250, max: 3000, step: 50 },
      description: '다음 검사 대기 시간(ms)',
    },
    layout: {
      table: { category: '호스트 · 배치' }, options: ['side', 'top'], description: '넓은 화면의 파일 위치',
      control: { type: 'inline-radio', labels: { side: '왼쪽', top: '위쪽' } },
    },
    renderer: hidden, radius: hidden, accent: hidden,
  },
  render: (args, context) => <PrintDesk {...settings(args, context.id === 'feedback--custom')} />,
} satisfies Meta<Args>
export default meta
type Story = StoryObj<typeof meta>

const files = import.meta.glob<string>(['./PrintDesk.tsx', './print.css'], {
  eager: true, query: '?raw', import: 'default',
})

function parameters(custom: boolean, hint: string) {
  return example<Args>('feedback', hint, args => `${files['./PrintDesk.tsx']}
const settings: PrintSettings = ${JSON.stringify(settings(args, custom), null, 2)}

export function Example() {
  return <>
    <PrintDesk {...settings} />
    <style>{\`
${files['./print.css']}\`}</style>
  </>
}`)
}

export const Default: Story = {
  name: '기본 · 인쇄 파일 검사',
  parameters: parameters(false, '시안을 보고 검사를 시작하세요. 알림이 닫혀도 검사 기록은 남습니다.'),
}

export const Custom: Story = {
  name: '맞춤 · 색상 오류 복구',
  args: { tone: 'error', layout: 'top', confirmLabel: '기록 삭제' },
  argTypes: {
    renderer: {
      table: { category: '호스트 · 렌더러', disable: false }, options: ['stack', 'row'],
      control: { type: 'inline-radio', labels: { stack: '두 줄', row: '한 줄' } },
      description: 'renderToast와 renderContent의 제목·버튼 배치. 좁은 곳에서는 줄바꿈합니다.',
    },
    radius: { table: design, control: { type: 'range', min: 0, max: 24 }, description: '알림·대화상자 모서리(px)' },
    accent: {
      table: design, options: ['green', 'blue'], description: '확인 버튼과 초점 테두리',
      control: { type: 'inline-radio', labels: { green: '청록', blue: '파랑' } },
    },
  },
  parameters: parameters(true, '검사 실패 후 다시 시도하고 기록을 비워 보세요. 모든 처리는 이 화면에서만 실행됩니다.'),
}
