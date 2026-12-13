import type { TaskProps } from './Tasks'

type Card = { title: string, owner: string, field: string, due: string }

export function cardSlots(cards: Card[], grip: boolean, detail: boolean): TaskProps['slots'] {
  const task = (id: string) => cards.find(card => card.title === id)!
  return {
    className: 'issue-board',
    messages: { empty: '여기에 작업 놓기', end: '마지막에 놓기' },
    renderItem: ({ itemId, dragging }) => {
      const { field, owner, due } = task(itemId)
      return <article data-moving={dragging}>
        <small>{field} · {owner}</small>
        <strong>{itemId}</strong>
        <span>마감 {due}</span>
      </article>
    },
    renderHandle: grip ? () => (
      <svg width="18" height="22" viewBox="0 0 18 22" fill="currentColor" aria-hidden="true">
        {[4, 11, 18].map(y => <g key={y}><circle cx="5" cy={y} r="2"/><circle cx="13" cy={y} r="2"/></g>)}
      </svg>
    ) : undefined,
    renderOverlay: detail ? ({ itemId, from }) => (
      <div className="issue-preview">
        <small>{from.groupId} · {task(itemId).owner}</small>
        <strong>{itemId}</strong>
      </div>
    ) : undefined,
  }
}
