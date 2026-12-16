import { useCallback, useLayoutEffect, useRef, useState as useLocalState } from 'react'
import { SearchSelection } from '@shared-components/search-selection'
import type { Book, FieldProps } from './Shelf'

export function Field({ config, settings }: FieldProps) {
  const { items, label, delay, response, filter } = settings
  const [phase, setPhase] = useLocalState('대기')
  const [retry, setRetry] = useLocalState(0)
  const [late, setLate] = useLocalState('')
  const paused = phase === '취소됨'
  const field = useRef<HTMLDivElement>(null)
  const action = useRef<HTMLButtonElement>(null)
  const handledRetry = useRef(0)
  const pending = useRef(new Set<() => void>())

  function focusSearch() {
    field.current?.querySelector<HTMLInputElement>('[role="combobox"]')?.focus()
  }
  useLayoutEffect(() => {
    if (retry) focusSearch()
  }, [retry])

  // 순서 역전 모드에서만 한 글자 요청을 더 오래 살려 둔다.
  function cancelAll() {
    for (const cancel of pending.current) cancel()
  }
  useLayoutEffect(() => cancelAll, [])
  const search = useCallback((query: string, signal: AbortSignal) => {
    // 재시도 한 번은 해당 요청만 복구한다. 다음 검색어는 다시 오류를 재현한다.
    const retrying = retry !== handledRetry.current
    handledRetry.current = retry
    const slow = response === 'race' && Array.from(query).length === 1
    setPhase('검색 중')
    setLate('')
    return new Promise<Book[]>((resolve, reject) => {
      function cancel() {
        window.clearTimeout(timer)
        pending.current.delete(cancel)
        reject(new DOMException('취소', 'AbortError'))
      }
      const timer = window.setTimeout(() => {
        pending.current.delete(cancel)
        signal.removeEventListener('abort', cancel)
        if (signal.aborted) setLate(query)
        else if (response === 'error' && query && !retrying) {
          setPhase('실패')
          reject(new Error('모의 오류'))
          return
        } else {
          if (action.current?.matches(':focus')) focusSearch()
          setPhase('완료')
        }
        resolve(filter === 'contains' ? items.filter(book => book.title.includes(query)) : items)
      }, delay + (slow ? 1800 : 0))
      pending.current.add(cancel)
      if (!slow) signal.addEventListener('abort', cancel, { once: true })
    })
  }, [items, delay, response, retry, filter])

  return (
    <div>
      <div className="club-request">
        <span aria-live="polite">모의 검색 · {phase}{late && ' · 늦게 도착한 “' + late + '” 무시'}</span>
        {(phase === '검색 중' || phase === '실패' || paused) && (
          <button type="button" ref={action} onClick={() => {
            if (phase === '검색 중') {
              cancelAll()
              setPhase('취소됨')
            } else {
              setPhase('검색 중')
              setRetry(n => n + 1)
            }
          }}>
            {phase === '검색 중' ? '검색 취소' : '다시 시도'}
          </button>
        )}
      </div>
      <div ref={field} hidden={paused}>
        <SearchSelection {...config} label={label} {...(paused ? { items: [] } : { search })} />
      </div>
      {response === 'race' && <p>한 글자 요청은 1.8초 더 걸립니다. ‘여’를 입력하고 바로 ‘바다’로 바꿔 보세요.</p>}
    </div>
  )
}
