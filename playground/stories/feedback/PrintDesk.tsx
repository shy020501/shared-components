import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import {
  Alert, ConfirmDialog, EmptyState, Loading, Modal, ToastProvider, useToast, type Tone,
} from '@shared-components/feedback'

export type PrintSettings = {
  tone: Tone
  durationMs: number
  message: string
  delay: number
  layout: 'side' | 'top'
  custom: boolean
  renderer: 'stack' | 'row'
  radius: number
  accent: 'blue' | 'green'
  confirmLabel: string
  emptyTitle: string
}

const labels = { info: '안내', success: '통과', warning: '주의', error: '실패' }
const reports = {
  info: '시안 1쪽의 해상도와 색상 모드를 확인했습니다.',
  success: '해상도와 재단 여백이 인쇄 기준을 충족합니다.',
  warning: '재단선 근처의 글자를 안쪽으로 옮겨 주세요.',
  error: '색상 프로필을 읽지 못했습니다. 기본 프로필로 다시 시도하세요.',
}

export function PrintDesk(settings: PrintSettings) {
  const { custom, accent, radius, renderer, layout } = settings
  const style = custom ? {
    '--sc-feedback-radius': radius + 'px',
    '--sc-feedback-accent': accent === 'green' ? '#09614f' : '#3548ba',
    '--sc-feedback-on-accent': '#fff',
  } as CSSProperties : undefined

  return (
    <section className="print-desk" style={style} data-layout={layout}>
      <ToastProvider className={custom ? 'print-stack print-notices' : 'print-stack'}
        renderToast={custom ? ({ message, tone, dismissButton }) => (
          <div className="print-toast" data-order={renderer}>
            <b>{labels[tone]}</b>
            <span>{message}</span>
            {dismissButton}
          </div>
        ) : undefined}>
        <Proof {...settings} />
      </ToastProvider>
    </section>
  )
}

function Cover() {
  return (
    <div className="print-cover">
      <b>파도와 빛</b>
      <small>해안 사진전 07.12</small>
    </div>
  )
}

type Report = { tone: Tone; message: string }

function Proof({ tone, message, durationMs, delay, custom, renderer, confirmLabel, emptyTitle }: PrintSettings) {
  const { push } = useToast()
  const [history, setHistory] = useState<Report[]>([])
  const [pending, setPending] = useState<{ retry: boolean; delay: number; durationMs: number } | null>(null)
  const [dialog, setDialog] = useState<'proof' | 'clear' | null>(null)
  const run = useRef<HTMLButtonElement>(null)
  const latest = history[0]
  const retry = latest?.tone === 'error'
  const close = () => setDialog(null)

  // Read the latest committed result without restarting the inspection timer.
  const result = useRef({ tone, message })
  useLayoutEffect(() => {
    result.current = { tone, message }
  }, [tone, message])

  useEffect(() => {
    if (!pending) return
    const timer = window.setTimeout(() => {
      const { tone, message } = result.current
      const report: Report = pending.retry
        ? { tone: 'success', message: '기본 색상 프로필로 검사를 마쳤습니다.' }
        : { tone, message: message || reports[tone] }
      setHistory(previous => [report, ...previous].slice(0, 5))
      setPending(null)
      push({ ...report, durationMs: pending.durationMs })
    }, pending.delay)
    return () => window.clearTimeout(timer)
  }, [pending, push])

  function inspect() {
    if (pending) return setPending(null)
    setPending({ retry, durationMs, delay })
  }

  function sample() {
    setHistory([{ tone: 'warning', message: '예시 · ' + reports.warning }])
    run.current?.focus()
  }

  return (
    <>
      <div className="print-file">
        <Cover />
        <div className="print-details">
          <strong>인쇄 전 검사</strong>
          <h1>파도와 빛.pdf</h1>
          <p>A3 포스터 · 1쪽 · 12.8 MB</p>
          <div className="print-tools">
            <button type="button" className="print-action" aria-haspopup="dialog"
              onClick={() => setDialog('proof')}>시안 보기</button>
            <button type="button" className="print-action print-primary" ref={run} onClick={inspect}>
              {pending ? '검사 중단' : retry ? '다시 시도' : '검사 시작'}
            </button>
          </div>
        </div>
      </div>
      <div className="print-log">
        <div className="print-tools">
          <h2>검사 기록</h2>
          <button type="button" className="print-action" aria-haspopup="dialog"
            aria-disabled={!latest || !!pending} onClick={() => latest && !pending && setDialog('clear')}>
            기록 비우기
          </button>
        </div>
        {pending ? <Loading label={custom ? '인쇄용 파일 검사 중' : undefined} /> : latest ? (
          <>
            <Alert tone={latest.tone} className={custom ? 'print-result' : undefined}>
              <b>{labels[latest.tone]}</b> {latest.message}
            </Alert>
            {history.length > 1 && <ol aria-label="이전 검사">
              {history.slice(1).map(({ tone, message }, index) =>
                <li key={index}>{labels[tone]} · {message}</li>)}
            </ol>}
          </>
        ) : (
          <EmptyState title={emptyTitle} className={custom ? 'print-empty' : undefined}
            action={<button type="button" className="print-action print-sample" onClick={sample}>예시 기록 불러오기</button>} />
        )}
        <p>최근 5건만 이 화면에 보관합니다. 다음 {durationMs ? '알림 ' + durationMs / 1000 + '초' : '알림 직접 닫기'}</p>
      </div>
      <Modal open={dialog === 'proof'} title="파도와 빛 · 인쇄 시안" onClose={close}
        renderContent={custom ? ({ title, body, closeButton }) => (
          <div className="print-dialog" data-order={renderer}>
            <div className="print-tools">{title}{closeButton}</div>
            {body}
          </div>
        ) : undefined}>
        <Cover />
        <p>297 × 420 mm · 300 dpi · CMYK</p>
      </Modal>
      <ConfirmDialog open={dialog === 'clear'} title="검사 기록을 비울까요?"
        confirmLabel={confirmLabel} onCancel={close}
        onConfirm={() => { setHistory([]); close() }}
        renderContent={custom ? ({ title, body, cancelButton, confirmButton }) => (
          <div className="print-dialog" data-order={renderer}>
            {title}{body}
            <div className="print-decide">{cancelButton}{confirmButton}</div>
          </div>
        ) : undefined}>
        이 화면의 기록 {history.length}건을 지웁니다. 원본 파일은 유지됩니다.
      </ConfirmDialog>
    </>
  )
}
