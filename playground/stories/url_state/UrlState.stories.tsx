import type { Meta, StoryObj } from '@storybook/react-vite'
import { defaults, settings } from '../../fixtures/url_state/settings'
import { example } from '../../shared/example'
import { Workshops, type WorkshopSettings } from './Workshops'
import './workshops.css'

const hook = { category: '공개 Hook · 키와 기본값' }
const design = { category: '디자인 · 호스트' }
const meta = {
  id: 'url-state',
  title: '탐색/URL State',
  args: defaults,
  argTypes: {
    areaKey: {
      table: hook, control: 'text',
      description: '지역 키. 영문자로 시작하는 영숫자·밑줄·하이픈 18자 이내. 빈 값·중복 키는 area로 대체합니다. 키와 기본값을 바꾸면 이력을 초기화합니다.',
    },
    area: {
      table: hook, options: ['all', 'east', 'west'], description: 'stringCodec 지역 기본값',
      control: { type: 'inline-radio', labels: { all: '전체', east: '동쪽', west: '서쪽' } },
    },
    seats: {
      table: hook, control: { type: 'range', min: 1, max: 4, step: 1 },
      description: 'numberCodec 최소 인원. 빈칸에는 이전 값이 남을 수 있어 Reset controls로 복원하세요.',
    },
    weekend: { table: hook, control: 'boolean', description: 'booleanCodec 주말 필터 기본값' },
    mode: {
      table: { category: '호스트 · 시작 설정' }, control: 'inline-radio', options: ['replace', 'push'],
      description: '시작 방식을 바꾸면 이력이 초기화됩니다. 이력을 유지하려면 화면에서 전환하세요.',
    },
    layout: {
      table: design, options: ['beside', 'below'], description: '넓은 화면의 이력 위치',
      control: { type: 'inline-radio', labels: { beside: '오른쪽', below: '아래' } },
    },
    accent: {
      table: design, options: ['indigo', 'pine'], description: '선택한 필터의 강조색',
      control: { type: 'inline-radio', labels: { indigo: '인디고', pine: '청록' } },
    },
    spacing: { table: design, control: { type: 'range', min: 8, max: 24 }, description: '항목 간격(px)' },
  },
  render: args => <Workshops {...settings(args)} />,
} satisfies Meta<WorkshopSettings>
export default meta

const files = import.meta.glob<string>(['./Workshops.tsx', './workshops.css'], {
  eager: true, query: '?raw', import: 'default',
})

export const Headless: StoryObj<typeof meta> = {
  name: 'Headless · 공방 필터 이력',
  parameters: example<WorkshopSettings>('url_state',
    '기본 UI가 없는 Hook입니다. push로 필터를 추가한 뒤 예제 이력에서 뒤로 이동하세요.',
    args => `${files['./Workshops.tsx']}
const settings: WorkshopSettings = ${JSON.stringify(settings(args), null, 2)}

export function Example() {
  return <>
    <Workshops {...settings} />
    <style>{\`
${files['./workshops.css']}\`}</style>
  </>
}`),
}
