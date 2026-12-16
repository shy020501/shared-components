import type { Meta, StoryObj } from '@storybook/react-vite'
import { useLayoutEffect, useState } from 'react'
import { useArgs } from 'storybook/preview-api'
import { branches, defaults, labels, queryLimit, settings, styleFor, type Settings } from '../../fixtures/tree_view/shelves'
import { example } from '../../shared/example'
import { Library } from './Library'
import { source } from './source'
import './library.css'

const host = { category: '호스트 · 서가 구성' }
const props = { category: '공개 Props' }
const design = { category: '디자인 · 공개 CSS 변수' }

type Changes = Partial<Pick<Settings, 'selected' | 'expanded' | 'query'>>

function LiveLibrary({ args, custom, update }: {
  args: Settings
  custom: boolean
  update: (changes: Changes) => void
}) {
  // Keep rapid input synchronous until Storybook has echoed the latest values.
  const [pending, setPending] = useState<Changes>()
  useLayoutEffect(() => {
    setPending(current => {
      if (!current) return current
      const keys = Object.keys(current) as (keyof Changes)[]
      return keys.every(key => JSON.stringify(current[key]) === JSON.stringify(args[key])) ? undefined : current
    })
  }, [args])
  function change(next: Changes) {
    setPending(current => ({ ...current, ...next }))
    update(next)
  }

  const options = settings({ ...args, ...pending })
  return <Library {...options} custom={custom} style={styleFor(options, custom)}
    search={query => change({ query })} expand={expanded => change({ expanded })}
    select={selected => change({ selected })} />
}

const meta = {
  id: 'tree-view',
  title: '탐색/Tree View',
  args: defaults,
  argTypes: {
    depth: {
      table: host, control: { type: 'range', min: 2, max: 4, step: 1 },
      description: '4단계에서 개별 도서까지 표시합니다. 깊이를 줄여도 선택과 펼침은 유지됩니다.',
    },
    disabled: { table: host, control: 'boolean', description: '보존 서가 선택 제한(isDisabled). 기존 선택은 유지합니다.' },
    multiple: { table: props, control: 'boolean', description: '여러 항목을 각각 선택하거나 해제합니다. 단일 선택은 첫 선택만 표시합니다.' },
    expandOnClick: {
      table: props, control: 'boolean',
      description: '상위 행을 클릭하면 선택을 유지하고 펼치거나 접습니다. 검색 중에는 행을 클릭해 선택합니다.',
    },
    query: {
      table: props, control: 'text',
      description: `Controls와 서가 검색창 모두 앞 ${queryLimit}글자만 검색에 적용합니다. 검색 중에는 일치하는 경로만 열립니다.`,
    },
    expanded: {
      table: props, options: branches, control: { type: 'check', labels },
      description: '평상시 펼칠 분류. 상위 분류가 열려 있고 깊이 안에 자식이 있어야 보입니다.',
    },
    selected: { table: { disable: true } },
    indent: { table: design, control: { type: 'range', min: 8, max: 32, step: 1 }, description: '단계별 들여쓰기(px)' },
    padding: { table: design, control: { type: 'range', min: 4, max: 16, step: 1 }, description: '노드 안쪽 여백(px)' },
    renderer: { table: { disable: true } },
    tone: { table: { disable: true } },
  },
  render(args, context) {
    const [, update] = useArgs<Settings>()
    return <LiveLibrary args={args} custom={context.id === 'tree-view--custom'} update={update} />
  },
} satisfies Meta<Settings>
export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  name: '기본 · 서가 분류 선택',
  parameters: example<Settings>('tree_view', '방향키로 서가를 탐색하고 Enter로 한 곳을 선택하세요.', args => source(args, false)),
}

export const Custom: Story = {
  name: '맞춤 · 도서 경로 모으기',
  args: { multiple: true, expandOnClick: true, padding: 8 },
  argTypes: {
    renderer: {
      table: { ...host, disable: false }, options: ['path', 'count'], description: 'renderNode의 보조 정보',
      control: { type: 'inline-radio', labels: { path: '상위 경로', count: '하위 항목 수' } },
    },
    tone: {
      table: { ...design, disable: false }, options: ['pine', 'blue'], description: '선택 배경과 초점 테두리',
      control: { type: 'inline-radio', labels: { pine: '솔잎', blue: '인디고' } },
    },
  },
  parameters: example<Settings>('tree_view', '‘여행’ 이름을 눌러 펼치고 접으세요. 상위 항목 선택은 Enter 또는 Space로 합니다.', args => source(args, true)),
}
