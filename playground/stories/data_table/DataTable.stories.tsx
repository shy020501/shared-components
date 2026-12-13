import type { Meta, StoryObj } from '@storybook/react-vite'
import { useArgs } from 'storybook/preview-api'
import { books, defaults, settings, styleFor, type Settings } from '../../fixtures/data_table/books'
import { example } from '../../shared/example'
import { Inventory } from './Inventory'
import { BookShelf } from './BookShelf'
import { source } from './source'
import './books.css'

const host = { category: '호스트 · 도서 데이터' }
const props = { category: '공개 Props' }
const design = { category: '디자인 · 여백과 강조' }
const details = {
  covers: { control: 'boolean', table: { ...host, disable: false }, description: '제목 옆에 표지 그림 표시' },
  tone: {
    table: { ...design, disable: false }, description: '수량과 주요 동작 강조색',
    options: ['indigo', 'pine'],
    control: { type: 'inline-radio', labels: { indigo: '인디고', pine: '솔잎' } },
  },
} as const

const meta = {
  id: 'data-table',
  title: '데이터/Data Table',
  args: defaults,
  argTypes: {
    caption: { control: 'text', table: props, description: '재고표 이름(최대 40자)' },
    pageSize: {
      table: props, control: { type: 'range', min: 1, max: books.length, step: 1 },
      description: '한 페이지의 행 수. 변경하면 첫 페이지로 이동합니다. 기본 설정은 Reset controls로 복원하세요.',
    },
    rowCount: {
      table: host, control: { type: 'range', min: 1, max: books.length, step: 1 },
      description: '첫 도서부터 가져올 행 수',
    },
    columns: {
      table: host, options: ['short', 'standard', 'full'], description: '열 구성·필터·정렬 허용을 바꾸면 검색 조건이 초기화됩니다.',
      control: { type: 'radio', labels: { short: '번호·도서명·재고', standard: '분류 포함', full: '분류와 정가 포함' } },
    },
    sortable: { table: host, control: 'boolean', description: '도서명·재고·정가 정렬 허용' },
    filters: { table: host, control: 'boolean', description: '도서명과 분류 열 필터 허용' },
    state: {
      table: { category: '시뮬레이션' }, options: ['ready', 'loading', 'empty', 'error'],
      description: '로컬 데이터 표시 상태. 로딩과 오류에서는 검색 조건이 사라집니다.',
      control: { type: 'inline-radio', labels: { ready: '정상', loading: '로딩', empty: '빈 목록', error: '오류' } },
    },
    padding: {
      table: design, control: { type: 'range', min: 4, max: 20, step: 1 },
      description: '셀 또는 도서 항목 안쪽 여백(px). 기본 표의 10은 제품 기본 여백입니다.',
    },
    tone: { table: { disable: true } },
    covers: { table: { disable: true } },
    view: { table: { disable: true } },
  },
  render(args, context) {
    const [, update] = useArgs<Settings>()
    const mode = context.id === 'data-table--headless' ? 'headless'
      : context.id === 'data-table--custom' ? 'custom' : 'default'
    const options = settings(args, mode)
    const props = {
      books: books.slice(0, options.rowCount), options, style: styleFor(options, mode),
      recover: () => update({ state: 'ready' }),
    }
    return mode === 'headless'
      ? <BookShelf {...props} switchView={view => update({ view })} />
      : <Inventory {...props} custom={mode === 'custom'} />
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  name: '기본 · 서점 재고 조회',
  parameters: example<Settings>('data_table', '‘바다’를 검색하고 분류에 ‘소설’을 입력한 뒤 재고를 정렬하세요.', args => source(args, 'default')),
}

export const Custom: Story = {
  name: '맞춤 · 재입고 도서 확인',
  args: { pageSize: 6, columns: 'full', tone: 'pine', padding: 8 },
  argTypes: details,
  parameters: example<Settings>('data_table', '재고를 적은 순으로 정렬해 2권 이하인 도서를 찾으세요.', args => source(args, 'custom')),
}

export const Headless: Story = {
  name: 'Headless · 표지와 목록 탐색',
  args: { pageSize: 6, columns: 'full', padding: 16 },
  argTypes: {
    ...details,
    caption: { table: host, description: '도서 목록 이름(최대 40자)' },
    view: {
      table: { ...host, disable: false }, options: ['cards', 'list'], description: '검색과 페이지를 유지하는 보기 방식',
      control: { type: 'inline-radio', labels: { cards: '카드', list: '목록' } },
    },
  },
  parameters: example<Settings>('data_table', '검색하거나 정렬한 뒤 카드와 목록에서 같은 도서를 확인하세요.', args => source(args, 'headless')),
}
