import { useState, type CSSProperties } from 'react'
import { DragDrop, type DragDropProps, type Move } from '@shared-components/drag-drop'

export type TaskProps = {
  initial: DragDropProps['groups']
  title: string
  crossGroup: boolean
  locked: string | null
  style: Record<string, string | undefined>
  slots?: Pick<DragDropProps, 'className' | 'messages' | 'renderItem' | 'renderHandle' | 'renderOverlay'>
}

function route({ itemId, from, to }: Move) {
  return itemId + ' · ' + from.groupId + ' ' + (from.index + 1) + ' → ' + to.groupId + ' ' + (to.index + 1)
}

export function Tasks({ initial, title, crossGroup, locked, style, slots }: TaskProps) {
  // 호스트가 순서와 정책을 관리합니다. onMove는 후보만 표시합니다.
  const [groups, setGroups] = useState(initial)
  const [result, setResult] = useState('')
  const policy = [locked && locked + ' 이동 제한', !crossGroup && '같은 그룹에서만 정렬'].filter(Boolean).join(' · ')

  function restriction({ itemId, from, to }: Move) {
    if (itemId === locked) return '표지 시안은 이동할 수 없습니다.'
    if (!crossGroup && from.groupId !== to.groupId) return '같은 그룹에서만 정렬할 수 있습니다.'
    return ''
  }

  function apply(move: Move) {
    const { itemId, from, to } = move
    const next = groups.map(group => ({ id: group.id, items: [...group.items] }))
    const source = next.find(group => group.id === from.groupId)
    const target = next.find(group => group.id === to.groupId)
    if (!source || !target || source.items[from.index] !== itemId || restriction(move)) {
      setResult('onDrop · 현재 순서나 정책이 달라 반영하지 않았습니다.')
      return
    }
    source.items.splice(from.index, 1)
    if (to.index < 0 || to.index > target.items.length) {
      setResult('onDrop · 대상 위치가 없어 반영하지 않았습니다.')
      return
    }
    target.items.splice(to.index, 0, itemId)
    setGroups(next)
    setResult('onDrop 반영 · ' + route(move))
  }

  return <section className="issue-tasks" data-single={initial.length === 1} style={style as CSSProperties}>
    <header>
      <h1>{title}</h1>
      <span>{groups.reduce((sum, group) => sum + group.items.length, 0)}건 · {policy || '자유롭게 이동'}</span>
    </header>
    <DragDrop {...slots} groups={groups}
      canMove={move => !restriction(move)}
      onStart={({ itemId }) => setResult('onStart · ' + itemId)}
      onMove={({ move, allowed }) => setResult('onMove · ' + route(move) + (allowed ? '' : ' · ' + restriction(move)))}
      onDrop={apply}
      onCancel={({ reason, itemId }) => {
        const reasons = {
          denied: itemId === locked ? '표지 시안은 이동할 수 없습니다.' : '같은 그룹에서만 정렬할 수 있습니다.',
          outside: '영역 밖', unchanged: '제자리', changed: '목록 변경', cancelled: '조작 취소',
        }
        setResult('onCancel · ' + itemId + ' · ' + reasons[reason])
      }}
    />
    <div className="issue-result" role="status">
      {result || '이동 결과가 여기에 표시됩니다.'}
    </div>
  </section>
}
