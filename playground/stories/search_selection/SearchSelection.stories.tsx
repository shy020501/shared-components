import type { Meta, StoryObj } from '@storybook/react-vite'
import { books, defaults, options, policies, responses, type Settings } from '../../fixtures/search_selection/books'
import { example } from '../../shared/example'
import { Shelf } from './Shelf'
import { Field as Local } from './Local'
import { Field as Delayed } from './Delayed'
import { Field as Catalogue } from './Custom'
import { Field as Board } from './Headless'
import { source } from './source'
import './shelf.css'

const props = { category: '공개 Props' }
const host = { category: '호스트 · 도서 목록' }
const design = { category: '디자인 · 배치' }
const simulation = { category: '시뮬레이션 · 로컬 응답' }
const hidden = { table: { disable: true } }

function scenario(name: string, Field: typeof Local, hint: string) {
  return {
    parameters: example<Settings>('search_selection', hint, args => source(args, name)),
    render(args: Settings) {
      const settings = options(args, name)
      const key = [settings.multiple, settings.items.length, settings.response].join('-')
      return <Shelf key={key} settings={settings} Field={Field} />
    },
  }
}

const meta = {
  id: 'search-selection',
  title: '입력/Search & Selection',
  args: defaults,
  argTypes: {
    label: { control: 'text', table: props, description: '입력과 목록 이름(최대 36자)' },
    multiple: { control: 'boolean', table: props, description: '여러 권 선택 허용. 변경 시 예제를 처음 상태로 되돌립니다.' },
    filter: {
      table: props, description: '검색 범위', options: policies,
      control: { type: 'inline-radio', labels: { contains: '제목 포함', prefix: '시작 일치', author: '저자 포함' } },
    },
    isDisabled: { control: 'boolean', table: props, description: '대출 중인 책은 선택 불가' },
    count: {
      control: { type: 'range', min: 1, max: books.length, step: 1 }, table: host,
      description: '검색 대상 권수. 변경 시 예제를 처음 상태로 되돌립니다.',
    },
    stacked: { control: 'boolean', table: design, description: '넓은 화면에서도 도서 정보를 검색 아래에 배치' },
    width: { control: { type: 'range', min: 32, max: 72, step: 1 }, table: design, description: '서가 최대 폭(rem)' },
    accent: hidden, gap: hidden, detail: hidden, delay: hidden, response: hidden,
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<Settings>

export const Default: Story = {
  name: '기본 · 독서 모임',
  ...scenario('Local', Local, '‘바다’를 입력하고 방향키로 책을 찾아 Enter로 선택하세요. 태그를 누르면 해제됩니다.'),
}

const presentation = (description: string) => ({
  gap: {
    table: { ...design, disable: false }, description,
    control: { type: 'range' as const, min: 4, max: 20, step: 1 },
  },
  accent: {
    table: { ...design, disable: false }, description: '활성 후보와 태그 강조색', options: ['iris', 'pine'],
    control: { type: 'inline-radio' as const, labels: { iris: '보라', pine: '소나무' } },
  },
})

export const Custom: Story = {
  name: '맞춤 · 도서 정보와 태그',
  args: { multiple: true, isDisabled: true },
  argTypes: {
    ...presentation('입력·태그 영역·상태·목록 사이와 태그 간격(px). 목록 안의 후보 간격은 유지됩니다.'),
    detail: {
      table: { ...host, disable: false }, options: ['author', 'genre'], description: 'renderItem과 renderTag 부가 정보',
      control: { type: 'inline-radio', labels: { author: '저자', genre: '분류' } },
    },
  },
  ...scenario('Custom', Catalogue, '태그로 추천 도서를 빼고 다른 책을 담아 보세요. 대출 중인 책은 건너뜁니다.'),
}

export const Headless: Story = {
  name: 'Headless · 후보 책장',
  args: { multiple: true, isDisabled: true, accent: 'iris', stacked: true },
  argTypes: presentation('입력·목록·선택 영역 사이와 후보 및 제외 버튼 간격(px)'),
  ...scenario('Headless', Board, '↑ ↓로 책장을 탐색하고 Enter로 담으세요. 초기화는 선택을 비우고 Reset controls는 추천 도서를 복원합니다.'),
}

export const AsyncSearch: Story = {
  name: '모의 검색 · 응답 지연과 재시도',
  args: { multiple: true },
  argTypes: {
    delay: {
      table: { ...simulation, disable: false }, description: '응답 지연(ms)',
      control: { type: 'range', min: 100, max: 2000, step: 100 },
    },
    response: {
      table: { ...simulation, disable: false }, options: responses,
      description: '변경 시 초기화합니다. 오류 모드에서는 새 검색어마다 실패합니다. 다시 시도를 누르면 해당 요청만 복구됩니다.',
      control: { type: 'inline-radio', labels: { normal: '정상', error: '오류', race: '순서 역전' } },
    },
  },
  ...scenario('Delayed', Delayed, 'Controls에서 응답을 바꿔 보세요. Esc는 목록만 닫고 검색 취소는 요청을 중단합니다.'),
}
