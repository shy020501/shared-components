import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { Stepper, useStepper, type StepperProps, type StepperStep } from '@shared-components/stepper'

export type Config = {
  view: 'default' | 'custom' | 'headless'
  orientation: 'horizontal' | 'vertical'
  count: number
  rehearsal: boolean
  result: 'retry' | 'pass' | 'block'
  delay: number
  finish: string
  gap: number
  tone: 'pine' | 'grape'
  labels: boolean
}

function availability(signal: AbortSignal, delay: number) {
  return new Promise<boolean>(resolve => {
    const timer = window.setTimeout(() => {
      signal.removeEventListener('abort', stop)
      resolve(true)
    }, delay)
    function stop() {
      window.clearTimeout(timer)
      resolve(false)
    }
    signal.addEventListener('abort', stop, { once: true })
  })
}

function ConsoleView(props: StepperProps) {
  const flow = useStepper(props)
  const { currentId, completedIds, pending, error, finished } = flow
  const active = props.steps.find(step => step.id === currentId)!
  const heading = useRef<HTMLHeadingElement>(null)
  const alert = useRef<HTMLParagraphElement>(null)
  const panel = useRef<HTMLElement>(null)
  const mounted = useRef(false)
  useLayoutEffect(() => {
    const root = panel.current
    const doc = root?.ownerDocument
    if (mounted.current && !pending && doc?.hasFocus() &&
        (doc.activeElement === doc.body || root?.contains(doc.activeElement))) {
      (error ? alert : heading).current?.focus()
    }
    mounted.current = true
  }, [currentId, pending, error, finished])

  return <section ref={panel} className="studio-console" aria-label="녹음 순서">
    <div className="studio-index">
      <label>단계 이동
        <select disabled={pending || finished} value={currentId ?? ''}
          onChange={event => void flow.goTo(event.target.value)}>
          {props.steps.map((step, i) =>
            <option key={step.id} value={step.id}>{i + 1}. {step.label}
              {completedIds.includes(step.id) && ' · 통과'}</option>)}
        </select>
      </label>
      <div role="status">{completedIds.length}/{props.steps.length}단계 통과
        {pending ? ' · 검증 중' : finished ? ' · 완료' : ''}</div>
    </div>
    <progress aria-label="진행률" value={flow.progress} max={100} />
    <h2 tabIndex={-1} ref={heading}>{active.label}</h2>
    {error && <p role="alert" ref={alert} tabIndex={-1}>{error}</p>}
    {props.renderStep(active.id)}
    <div className="studio-nav">
      <button type="button" disabled={!completedIds.length || pending || finished}
        onClick={() => void flow.back()}>이전</button>
      <button type="button" disabled={pending || finished} onClick={() => void flow.next()}>
        {active === props.steps.at(-1) ? props.messages?.finish : '다음'}
      </button>
    </div>
  </section>
}

const options = {
  slot: ['오전 10시', '오후 2시', '오후 5시'],
  mic: ['콘덴서 마이크', '다이내믹 마이크'],
  rehearsal: ['10분', '20분'],
  mix: ['원본만 받기', '믹싱 포함'],
}
type Choice = keyof typeof options

const initial = { slot: '오전 10시', mic: '콘덴서 마이크', rehearsal: '10분', mix: '원본만 받기' }

function Session({ config, values, choose }: {
  config: Config
  values: typeof initial
  choose: (id: Choice, option: string) => void
}) {
  const { count, rehearsal, delay, result, view, orientation, finish, gap, tone, labels } = config
  const [booked, setBooked] = useState('')
  const failed = useRef('')
  const revision = JSON.stringify([values.slot, result, delay])
  useLayoutEffect(() => { failed.current = '' }, [revision])
  const choices: { id: Choice; label: string }[] = [{ id: 'slot', label: '녹음 시간' }]
  if (count >= 3) choices.push({ id: 'mic', label: '마이크' })
  if (rehearsal) choices.push({ id: 'rehearsal', label: '리허설' })
  if (count >= 4) choices.push({ id: 'mix', label: '후반 작업' })
  const summary = choices.map(({ id }) => values[id]).join(' · ')
  const steps: StepperStep[] = choices.map(({ id, label }) => ({
    id, label,
    revision: id === 'slot' ? revision : values[id],
    validate: id === 'slot' ? async signal => {
      if (!await availability(signal, delay) || signal.aborted) return false
      if (result === 'retry' && failed.current !== revision) {
        failed.current = revision
        return false
      }
      return result !== 'block'
    } : undefined,
  }))
  steps.push({ id: 'review', label: '예약 확인' })

  const guidance = {
    retry: '첫 조회는 실패합니다. 같은 시간으로 다시 시도하세요.',
    pass: '모든 시간에 예약할 수 있습니다.',
    block: '모든 시간대가 마감됐습니다. 검사 결과를 통과로 바꿔 보세요.',
  }
  const props: StepperProps = {
    steps,
    messages: { finish, validationError: result === 'block' ? '잔여 시간이 없습니다.' : '조회에 실패했습니다. 다시 시도하세요.' },
    onComplete: () => setBooked(summary),
    renderStep(id) {
      if (booked) return <p>예약 완료 · {booked}</p>
      if (id === 'review') return <p>{summary}</p>
      const choice = choices.find(item => item.id === id)!
      return <>
        <div className="studio-options" role="group" aria-label={choice.label}>
          {options[choice.id].map(option => <button type="button" key={option}
            aria-pressed={values[choice.id] === option}
            onClick={() => choose(choice.id, option)}>{option}</button>)}
        </div>
        {id === 'slot' && <p>모의 조회 {delay}ms · {guidance[result]}</p>}
      </>
    },
  }
  const accent = tone === 'pine' ? '#116457' : '#654091'
  const style = {
    '--studio-color': view === 'default' ? '#164e78' : accent,
    '--sc-stepper-accent': view === 'custom' ? accent : undefined,
    '--sc-stepper-gap': view !== 'headless' && gap !== 16 ? gap + 'px' : undefined,
    '--studio-gap': gap + 'px',
  } as CSSProperties
  return <div style={style} className="studio-flow">
    {view === 'headless' ? <ConsoleView {...props} /> :
      <Stepper {...props} orientation={orientation}
        renderLabel={view === 'custom' && labels ? (step, current, passed) =>
          <strong>{step.label}<small>{current && !passed ? '진행 중' : passed ? '통과' : '대기'}</small></strong>
          : undefined} />}
  </div>
}

export function Recording(config: Config) {
  const [values, setValues] = useState(initial)
  const [run, setRun] = useState(0)
  // 외부에서 단계나 조회 정책을 바꾸면 입력은 보존하고 진행만 다시 시작한다.
  const session = JSON.stringify([run, config.count, config.rehearsal, config.result, config.delay])
  return <section className="studio">
    <header>
      <h1>녹음실 예약</h1>
      <button type="button" onClick={() => { setValues(initial); setRun(n => n + 1) }}>처음부터</button>
    </header>
    <Session key={session} config={config} values={values}
      choose={(id, option) => setValues({ ...values, [id]: option })} />
  </section>
}
