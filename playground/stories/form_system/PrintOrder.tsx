import { useId, useLayoutEffect, useRef, useState, type CSSProperties, type RefObject } from 'react'
import { Form } from '@shared-components/form-system'

export type Settings = {
  title: string
  stock: boolean
  minimum: number
  delay: number
  failFirst: boolean
  columns: boolean
  gap: number
  custom: boolean
}

type Order = { title: string; copies: string; stock?: string }

function SubmitButton({ busy, pending, retry, status }: {
  busy: boolean
  pending: boolean
  retry: boolean
  status: RefObject<HTMLDivElement | null>
}) {
  const button = useRef<HTMLButtonElement>(null)
  const submitted = useRef(false)
  useLayoutEffect(() => {
    // 실제 요청이 끝나고 Form이 잠금을 해제할 때만 초점을 복구한다.
    if (pending) submitted.current = true
    if (busy || pending || !submitted.current) return
    submitted.current = false
    const target = retry ? button.current : status.current
    const doc = target?.ownerDocument
    if (doc?.hasFocus() && doc.activeElement === doc.body) target?.focus()
  }, [busy, pending, retry, status])

  return <button ref={button} type="submit">
    {busy ? '접수 중…' : retry ? '다시 접수' : '인쇄 신청'}
  </button>
}

export function PrintOrder(settings: Settings) {
  const { title, stock, minimum, delay, failFirst, columns, gap, custom } = settings
  const [attempts, setAttempts] = useState(0)
  const [pending, setPending] = useState(false)
  const [receipt, setReceipt] = useState('')
  const [generation, restart] = useState(0)
  const cancel = useRef<(() => void) | null>(null)
  const hint = useId()
  const status = useRef<HTMLDivElement>(null)
  const first = useRef<HTMLInputElement>(null)

  useLayoutEffect(() => () => cancel.current?.(), [])
  useLayoutEffect(() => {
    if (generation) first.current?.focus()
  }, [generation])

  function clear() {
    setPending(false)
    setAttempts(0)
    setReceipt('')
  }

  async function submit(order: Order) {
    setPending(true)
    setAttempts(n => n + 1)
    setReceipt('')
    const ready = await new Promise<boolean>(resolve => {
      const timer = window.setTimeout(() => resolve(true), delay)
      cancel.current = () => {
        window.clearTimeout(timer)
        resolve(false)
      }
    })
    cancel.current = null
    if (!ready) return
    setPending(false)
    if (failFirst && attempts === 0) throw new Error('모의 접수 실패')
    setReceipt([order.title.trim(), order.copies + '부', order.stock].filter(Boolean).join(' · '))
  }

  const initial: Order = { title, copies: '', ...(stock && { stock: '미색 모조지' }) }
  const style = {
    '--sc-form-gap': !custom && gap === 12 ? undefined : gap + 'px',
    ...(custom && { '--sc-form-error-color': 'var(--print-error, #a12835)' }),
  } as CSSProperties

  return (
    <section className="print-order" style={style}>
      <header>
        <h1>{custom ? '소책자 제작 의뢰' : '포스터 인쇄 신청'}</h1>
        <span>로컬 제출 {attempts}회</span>
      </header>
      <Form<Order> key={generation} defaultValues={initial} onSubmit={submit}>
        {({ register, describe, errors, reset, isSubmitting, submitError }) => {
          const project = register('title', {
            validate: value => !!value.trim() || '작업명을 입력하세요.',
          })
          const fields = <>
            <label>작업명
              <input placeholder="예) 숲의 기록" {...project}
                ref={node => { project.ref(node); first.current = node }} />
            </label>
            <div>
              <label>인쇄 수량 (부)
                <input inputMode="numeric" placeholder={String(minimum)}
                  {...register('copies', {
                    validate: value => /^\d+$/.test(value) && +value >= minimum && +value <= 500 ||
                      '수량은 ' + minimum + '부터 500까지 정수로 입력하세요.',
                  })} {...describe('copies', hint)} />
              </label>
              <small id={hint}>최소 {minimum}부 · 최대 500부</small>
            </div>
            {stock && <label>용지
              <select {...register('stock')}>
                <option>미색 모조지</option><option>백색 아트지</option>
              </select>
            </label>}
          </>
          return <>
            {columns ? <div className="print-columns">{fields}</div> : fields}
            <div className="print-actions">
              <button type="button" onClick={() => { reset(); clear() }}>초기화</button>
              {custom && errors.title &&
                <button type="button" onClick={() => first.current?.focus()}>작업명 수정</button>}
              <SubmitButton busy={isSubmitting} pending={pending} retry={!!submitError} status={status} />
            </div>
          </>
        }}
      </Form>
      <footer>
        <div role="status" tabIndex={-1} ref={status}>
          {pending ? '응답 대기 중' : receipt ? '최근 접수 완료 · ' + receipt :
            failFirst && !attempts ? '첫 요청은 실패합니다. 입력을 유지한 채 다시 접수하세요.' :
            '입력한 내용은 외부로 보내지 않습니다.'}
        </div>
        {pending && <button type="button" onClick={() => {
          cancel.current?.()
          clear()
          restart(n => n + 1)
        }}>취소하고 새로 시작</button>}
      </footer>
    </section>
  )
}
