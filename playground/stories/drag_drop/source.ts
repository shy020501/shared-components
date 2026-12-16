import { settings, type Settings } from '../../fixtures/drag_drop/tasks'

const files = import.meta.glob<string>(['./Tasks.tsx', './cards.tsx', './tasks.css'], {
  eager: true, query: '?raw', import: 'default',
})

export function source(args: Settings, custom: boolean) {
  const { cards, grip, detail, ...options } = settings(args, custom)
  const slots = custom ? ` slots={cardSlots(cards, ${grip}, ${detail})}` : ''
  const data = cards.map(card => JSON.stringify(card)).join(',\n  ')
  return `${files['./Tasks.tsx'].replace(/^export /gm, '').trim()}

${custom ? files['./cards.tsx'].replace(/^import type .*\r?\n\s*/, '').replace('export function', 'function') : ''}
// Controls에서 정한 초기 목록입니다. 이후 이동은 호스트 상태에만 반영합니다.
export function TaskExample() {
  return <>
    <Tasks {...options}${slots} />
    <style>{styles}</style>
  </>
}

const options = ${JSON.stringify(options, null, 2)}
${custom ? 'const cards = [\n  ' + data + '\n]\n' : ''}
const styles = \`${files['./tasks.css']}\``
}
