import type { Meta, StoryObj } from '@storybook/react-vite'
import { useLayoutEffect } from 'react'
import { defaults, locks, options, runs, shortcuts, type Settings } from '../../fixtures/command_palette/trip'
import { example } from '../../shared/example'
import { Notebook } from './Notebook'
import { source } from './source'
import './notebook.css'

const props = { category: '공개 Props' }
const host = { category: '호스트 · 일정과 명령' }
const design = { category: '디자인 · 배치와 공개 CSS 변수' }
const simulation = { category: '시뮬레이션 · 명령 실행' }
const hidden = { table: { disable: true } }

function PreviewNotebook({ settings }: { settings: ReturnType<typeof options> }) {
  useLayoutEffect(() => {
    if (settings.shortcut !== undefined) return

    // 팔레트는 닫힐 때마다 document에 다시 구독한다. 이번 키의 처리 결과를
    // 그 뒤에 확인해 Storybook의 window.onkeydown으로 중복 전달하지 않는다.
    function afterPalette(event: KeyboardEvent) {
      document.removeEventListener('keydown', afterPalette)
      if (event.defaultPrevented) event.stopPropagation()
    }
    function beforePalette(event: KeyboardEvent) {
      document.removeEventListener('keydown', afterPalette)
      if (event.key.toLowerCase() === 'k' && event.ctrlKey !== event.metaKey && !event.altKey && !event.shiftKey) {
        document.addEventListener('keydown', afterPalette)
      }
    }
    window.addEventListener('keydown', beforePalette, true)
    return () => {
      window.removeEventListener('keydown', beforePalette, true)
      document.removeEventListener('keydown', afterPalette)
    }
  }, [settings.shortcut])
  return <Notebook settings={settings} />
}

const meta = {
  id: 'command-palette',
  title: '탐색/Command Palette',
  args: defaults,
  argTypes: {
    shortcut: {
      table: props, options: shortcuts, description: '미리보기 안에서만 동작하며 메모 편집 중에는 열리지 않습니다.',
      control: { type: 'inline-radio', labels: { default: 'Ctrl / ⌘ + K', altJ: 'Alt + J', off: '사용 안 함' } },
    },
    commands: {
      table: props, options: ['all', 'move', 'view'], description: '명령 구성',
      control: { type: 'inline-radio', labels: { all: '전체', move: '이동만', view: '보기만' } },
    },
    group: { table: host, control: 'boolean', description: '명령을 이동과 보기 그룹으로 구분' },
    disabled: {
      table: host, options: locks, description: '선택한 구성 안에서 실행을 제한합니다.',
      control: { type: 'inline-radio', labels: { none: '모두 허용', first: '첫 명령 잠금', all: '모두 잠금' } },
    },
    search: {
      table: props, options: ['default', 'prefix'], description: '명령 필터. 키워드 예시 “star”, “next”',
      control: { type: 'inline-radio', labels: { default: '이름과 키워드', prefix: '이름 시작 일치' } },
    },
    title: { table: host, control: 'text', description: '수첩 제목(최대 40자)' },
    run: {
      table: simulation, options: runs, description: '변경 시 수첩을 초기화합니다. 실패한 명령은 다시 실행할 수 있습니다.',
      control: { type: 'inline-radio', labels: { instant: '즉시', delay: '지연', fail: '첫 실행 실패' } },
    },
    delay: {
      table: simulation, if: { arg: 'run', neq: 'instant' }, description: '실행 대기(ms)',
      control: { type: 'range', min: 100, max: 3000, step: 100 },
    },
    vertical: { table: design, control: 'boolean', description: '일정을 세로 목록으로 표시' },
    width: { table: design, description: '수첩 최대 폭(rem)', control: { type: 'range', min: 30, max: 68, step: 1 } },
    radius: hidden, accent: hidden, detail: hidden,
  },
  render(args, context) {
    const settings = options(args, context.id === 'command-palette--custom')
    return <PreviewNotebook settings={settings} key={settings.run} />
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  name: '기본 · 여행 수첩',
  parameters: example<Settings>('command_palette', '명령을 열고 “다음”을 검색해 Enter로 일정을 이동하세요. 메모는 장소별로 남습니다.',
    args => source(args, false)),
}

export const Custom: Story = {
  name: '맞춤 · 명령 설명과 실행 상태',
  args: { shortcut: 'altJ', run: 'delay', disabled: 'first', vertical: true },
  argTypes: {
    detail: {
      table: { ...host, disable: false }, description: 'renderCommand 보조 행', options: ['hint', 'keyword'],
      control: { type: 'inline-radio', labels: { hint: '동작 설명', keyword: '검색 키워드' } },
    },
    accent: {
      table: { ...design, disable: false }, description: '선택 표시와 초점 윤곽', options: ['blue', 'berry'],
      control: { type: 'inline-radio', labels: { blue: '파랑', berry: '자주' } },
    },
    radius: {
      table: { ...design, disable: false }, description: '모서리 반경(px)',
      control: { type: 'range', min: 0, max: 22, step: 1 },
    },
  },
  parameters: example<Settings>('command_palette', '방향키로 잠긴 명령을 건너뛰고 책갈피를 전환하세요. 실행 중에는 Esc로 취소할 수 있습니다.',
    args => source(args, true)),
}
