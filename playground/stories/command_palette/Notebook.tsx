import { useRef, useState, type CSSProperties } from 'react'
import { CommandPalette, type Command, type CommandPaletteProps } from '@shared-components/command-palette'
import type { options } from '../../fixtures/command_palette/trip'

type Settings = ReturnType<typeof options>

function waitForAction(delay: number, signal: AbortSignal) {
  return new Promise<void>((resolve, reject) => {
    function cancel() {
      window.clearTimeout(timer)
      reject(new DOMException('취소', 'AbortError'))
    }
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', cancel)
      resolve()
    }, delay)
    signal.addEventListener('abort', cancel, { once: true })
  })
}

export function Notebook({ settings }: { settings: Settings }) {
  const { title, stops, run, delay, shortcut, custom, prefix, keyword } = settings
  const [index, move] = useState(0)
  const [notes, edit] = useState<string[]>(stops.map(stop => stop.note))
  const [pinned, mark] = useState<number[]>([])
  const [large, enlarge] = useState(false)
  const [last, setLast] = useState('')
  const retried = useRef(new Set<string>())
  const stop = stops[index]

  const details = new Map<string, { title: string; caption: string }>(settings.commands.map(action => [action.id, {
    title: action.label,
    caption: keyword ? action.keywords.join(' · ') : action.hint,
  }]))
  const commands: Command[] = settings.commands.map(action => ({
    ...action,
    label: custom ? action.label + ' ' + details.get(action.id)!.caption + (action.disabled ? ' 잠김' : '') : action.label,
    revision: run + delay,
    async run(signal) {
      if (delay) await waitForAction(delay, signal)
      signal.throwIfAborted()
      if (run === 'fail' && !retried.current.has(action.id)) {
        retried.current.add(action.id)
        throw new Error('모의 실패')
      }
      switch (action.id) {
        case 'next': move((index + 1) % stops.length); break
        case 'previous': move((index + stops.length - 1) % stops.length); break
        case 'pin': mark(pinned.includes(index) ? pinned.filter(i => i !== index) : [...pinned, index]); break
        case 'enlarge': enlarge(!large); break
      }
      setLast(action.label)
    },
  }))
  const slots: CommandPaletteProps['renderCommand'] = ({ command, active, disabled, pending }) => (
    <span className="trip-action">
      <span>
        <strong>{details.get(command.id)?.title}</strong>{' '}
        <small>{details.get(command.id)?.caption}</small>
      </span>{' '}
      <span>{pending ? '…' : disabled ? '잠김' : active ? '↵' : ''}</span>
    </span>
  )
  const style = custom ? {
    '--sc-command-accent': settings.accent,
    '--sc-command-radius': settings.radius + 'px',
  } : {}
  return (
    <section className="trip-notes" style={{ ...style, maxWidth: settings.width + 'rem' } as CSSProperties}>
      <header>
        <h1>{title}</h1>
        <div className="trip-tools">
          <kbd>{settings.shortcutName}</kbd>
          <CommandPalette commands={commands} shortcut={shortcut}
            search={prefix ? (command, query) => details.get(command.id)!.title.startsWith(query) : undefined}
            className={custom ? 'trip-menu' : undefined}
            renderCommand={custom ? slots : undefined}
            renderGroup={custom ? ({ group, count }) => <strong>{group} · {count}</strong> : undefined}
          />
        </div>
      </header>
      <ol aria-label="오늘 일정" data-vertical={settings.vertical}>
        {stops.map((place, i) => (
          <li key={place.title} aria-current={index === i ? 'step' : undefined}>
            <time>{place.time}</time>
            <strong>{place.title}</strong>
            {pinned.includes(i) && <span>★ 책갈피</span>}
          </li>
        ))}
      </ol>
      <label>
        {stop.title} 메모
        <textarea rows={3} style={{ fontSize: large ? '1.35rem' : '1rem' }}
          value={notes[index]} onChange={event => edit(notes.map((text, i) => i === index ? event.target.value : text))} />
      </label>
      <footer>
        <span aria-live="polite">{last ? '실행 완료 · ' + last : commands.length + '개 명령'}</span>
        {run === 'fail' && <span>명령별 첫 실행은 실패합니다. Enter로 다시 시도하세요.</span>}
        {run === 'delay' && <span>실행 중 Esc로 취소할 수 있습니다.</span>}
      </footer>
    </section>
  )
}
