import { useState, type CSSProperties } from 'react'
import { ResizablePanel, type ResizablePanelProps, type Sizes } from '@shared-components/resizable-panel'

const segments = [
  {
    title: '새벽의 플랫폼', time: '00:00', location: '정동진역',
    text: '새벽 다섯 시, 기차에서 내리면 가장 먼저 파도 소리가 들립니다. 선로와 바다 사이의 작은 역에서 오늘의 여행을 시작합니다.',
    note: '열차가 멀어지는 소리를 첫 문장 앞에 5초 남겨 주세요.',
  },
  {
    title: '바람이 만든 숲', time: '02:15', location: '강릉 솔숲',
    text: '해변을 따라 난 길에 소나무가 나란히 서 있습니다. 한쪽으로 휜 나무마다 바람이 불어온 방향이 보입니다.',
    note: '솔잎에 부딪히는 바람 소리로 전환합니다.',
  },
  {
    title: '항구의 점심', time: '05:40', location: '주문진항',
    text: '점심 무렵의 항구는 분주합니다. 그물을 손보던 어부가 일손을 멈추고 골목 끝 식당으로 향합니다.',
    note: '시장 녹음에서 그릇 소리가 나는 구간을 사용하세요.',
  },
]

type Options = {
  initial: Sizes
  orientation: ResizablePanelProps['orientation']
  min: number
  max: number
  requested: number
  collapsible: boolean
  custom: boolean
  arrows: boolean
  style: Record<string, string | undefined>
}

function ratio(value: number) {
  return Number(value.toFixed(3)) + '%'
}

export function Studio(options: Options) {
  const [selected, select] = useState(0)
  const [scripts, edit] = useState(segments.map(part => part.text))
  const { initial, requested, min, max, collapsible } = options
  // 크기 제약이나 패널 수가 바뀌어도 선택한 장면과 대본은 보존합니다.
  return <ReadingRoom key={JSON.stringify([initial, requested, min, max, collapsible])}
    {...options} selected={selected} select={select} scripts={scripts} edit={edit} />
}

function ReadingRoom({
  initial, requested, min, max, orientation, collapsible, custom, arrows, style,
  selected, select, scripts, edit,
}: Options & {
  selected: number, select: (index: number) => void
  scripts: string[], edit: (next: string[]) => void
}) {
  const current = segments[selected]
  const [sizes, setSizes] = useState<Sizes>(initial)
  const [saved, save] = useState<Sizes>(initial)
  const index = custom ? '재생 순서' : '취재 목록'
  const panels = [
    {
      id: 'index', label: index, min, max, collapsible,
      content: <nav aria-label={index} className="studio-list">
        {segments.map((part, i) =>
          <button key={part.title} type="button" aria-current={selected === i ? 'true' : undefined}
            onClick={() => select(i)}>
            <small>{custom ? part.time : part.location}</small>
            <strong>{part.title}</strong>
          </button>
        )}
      </nav>,
    },
    {
      id: 'script', label: custom ? '방송 대본' : '기록', min: 10,
      content: <article>
        <small>{current.location} · {current.time}</small>
        <h2>{current.title}</h2>
        {custom ? <textarea aria-label={current.title + ' 대본'} value={scripts[selected]}
          onChange={event => edit(scripts.map((line, i) => i === selected ? event.target.value : line))} />
          : <p>{current.text}</p>}
      </article>,
    },
    ...(initial.notes === undefined ? [] : [{
      id: 'notes', label: '제작 메모', min: 10,
      content: <aside><strong>제작 메모</strong><p>{current.note}</p></aside>,
    }]),
  ]

  // 기본 화면은 변경 통지만 받습니다. 편집 화면은 현재 비율과 저장한 비율을 따로 관리합니다.
  const layout: Partial<ResizablePanelProps> = custom ? {
    sizes, className: 'studio-split',
    renderHandle: ({ beforeId, orientation, sizes }) =>
      <b data-axis={arrows ? undefined : orientation}>
        {arrows ? (orientation === 'horizontal' ? '↔' : '↕') : ratio(sizes[beforeId])}
      </b>,
  } : { initialSizes: initial }
  const summary = (map: Sizes) => panels.map(({ id }) => ratio(map[id])).join(' / ')

  return <section className="coast-studio" data-edit={custom} data-axis={orientation} style={style as CSSProperties}>
    <header>
      <h1>동해 산책 · {custom ? '대본 편집' : '취재 노트'}</h1>
      {custom && <div>
        <button type="button" disabled={!sizes.index} onClick={() => save(sizes)}>비율 저장</button>
        <button type="button" onClick={() => setSizes(saved)}>저장한 비율 복원</button>
      </div>}
    </header>
    <ResizablePanel {...layout} panels={panels} orientation={orientation} onSizesChange={setSizes} />
    <footer>
      <output>{panels.map(({ id, label }) => label + ' ' + ratio(sizes[id])).join(' · ')}</output>
      <span>{index} 범위 {min}~{max}% · 초기 {ratio(initial.index)}
        {requested !== initial.index && ' (' + requested + '%에서 보정)'}</span>
      {custom && <span role="status">저장한 비율 {summary(saved)}</span>}
    </footer>
  </section>
}
